using CSharpNumerics.Engines.Exoplanet.Data;
using CSharpNumerics.Engines.Exoplanet.Enums;
using CSharpNumerics.Engines.Exoplanet.Features;
using CSharpNumerics.Engines.Exoplanet.Pipeline;
using CSharpNumerics.Engines.Exoplanet.Vetting;
using ExoplanetHunter.Domain.Catalog;
using ExoplanetHunter.Transit.Vetting;

namespace ExoplanetHunter.Transit;

public sealed record TransitAnalysisOptions
{
    /// <summary>Points are averaged into bins of this length before the search (TESS 2-min data → 10 min).</summary>
    public double SearchBinMinutes { get; init; } = 10;

    /// <summary>Bin length of the light curve shown in the app.</summary>
    public double DisplayBinMinutes { get; init; } = 30;

    public int PeriodogramPoints { get; init; } = 1500;

    public double MinPeriodDays { get; init; } = 0.3;

    /// <summary>
    /// The BLS grid in CSharpNumerics is linear in period. 20,000 trials over one or a few
    /// sectors keep the phase drift below a transit duration for short periods.
    /// </summary>
    public int TrialPeriods { get; init; } = 20_000;

    public int MaxPlanets { get; init; } = 3;

    /// <summary>Relative period difference within which a candidate counts as a catalogue planet.</summary>
    public double MatchTolerance { get; init; } = 0.01;

    /// <summary>
    /// Fewest transits with data a candidate needs for a vetting score. The model learned from
    /// vetted TOIs and cannot tell a planet from an instrument effect seen only once or twice:
    /// in the first scored run, unmatched signals with 0–5 transits averaged 0.6, those with 6 or
    /// more 0.24.
    /// </summary>
    public int MinTransitsToScore { get; init; } = 3;

    /// <summary>
    /// Count only clean transits (<see cref="CleanTransits"/>) towards <see cref="MinTransitsToScore"/>:
    /// fully covered, away from gaps and the ends of the data, and away from the other candidates'
    /// transits. Off counts every transit with data.
    /// </summary>
    public bool RequireCleanTransits { get; init; } = true;

    /// <summary>
    /// Planet score from which an unmatched signal counts as interesting
    /// (<see cref="TransitCandidateResult.Interesting"/>): where the app already says "looks like a planet".
    /// </summary>
    public double InterestingScore { get; init; } = 0.7;

    /// <summary>
    /// Period ratios at which a candidate still counts as a catalogue planet when no candidate has
    /// its period, in the order they are tried. BLS locks on to a fraction of the true period
    /// when only every second or third dip is a transit (seen for TOI-700 c and HD 136352 c at a
    /// third), and to a multiple when transits fall in gaps.
    /// </summary>
    public IReadOnlyList<double> HarmonicRatios { get; init; } = [2, 1 / 2.0, 3, 1 / 3.0, 4, 1 / 4.0, 5, 1 / 5.0];
}

/// <summary>
/// Runs the CSharpNumerics.Engines exoplanet pipeline (detrend → BLS → fit → validate, repeated
/// for several planets) on TESS sectors of one star and packages the result for the app. With a
/// <see cref="CandidateVetter"/>, each candidate also gets a vetting score.
/// </summary>
public sealed class TransitAnalyzer(TransitAnalysisOptions? options = null, CandidateVetter? vetter = null)
{
    /// <summary>
    /// Bump when a change to the analysis (or to the Engines package) changes the results, so the
    /// next scheduled run re-analyses every star instead of keeping results it would reuse.
    /// </summary>
    public const int Version = 8;

    private readonly TransitAnalysisOptions _options = options ?? new();

    public TransitResult Analyze(Star star, IEnumerable<Planet> knownPlanets, long ticId,
        IReadOnlyList<SectorLightCurve> sectors, DateTimeOffset generatedAt)
    {
        var (time, flux, error) = Join(sectors);
        if (time.Length < 100)
            throw new InvalidDataException($"Only {time.Length} good points in the selected sectors.");
        var unbinned = new LightCurve(time, flux, error, new int[time.Length],
            new LightCurveMetadata($"TIC {ticId}", "TESS", 0, CadenceType.Short));

        (time, flux, error) = Bin(time, flux, error, _options.SearchBinMinutes / 1440.0);

        double span = time[^1] - time[0];
        var config = new TransitDetectionConfig
        {
            MinPeriodDays = _options.MinPeriodDays,
            // Two transits must fall inside the observed span.
            MaxPeriodDays = Math.Clamp(span / 2, _options.MinPeriodDays * 2, 100),
            NumTrialPeriods = _options.TrialPeriods,
            MaxPlanets = _options.MaxPlanets,
            DetrendingMethod = DetrendingMethod.MedianFilter,
            // ~17 h at 10-minute bins: wider than any transit we search for, narrower than stellar variability.
            DetrendingWindowSize = OddAtLeast3((int)Math.Round(1000 / _options.SearchBinMinutes)),
        };

        var lightCurve = new LightCurve(time, flux, error, new int[time.Length],
            new LightCurveMetadata($"TIC {ticId}", "TESS", 0, CadenceType.Short));

        var processed = LightCurvePreprocessor.Preprocess(lightCurve, config);
        var search = PeriodSearcher.Search(processed, config);

        var found = TransitDetectionPipeline.Detect(lightCurve, config)
            .Select(c => (Candidate: c, Result: ToResult(c, processed, config)))
            .Where(x => HasSignal(x.Result))
            .ToArray();
        var candidates = found.Select(x => x.Candidate).ToArray();

        var scores = Vet(unbinned, star, candidates);
        var candidateResults = found
            .Select((x, i) => x.Result with { VettingScore = scores[i].Score, TransitsObserved = scores[i].Transits, CleanTransits = scores[i].Clean })
            .ToList();
        var known = MatchKnownPlanets(knownPlanets, candidateResults, config.MaxPeriodDays);
        foreach (var match in known.Where(k => k.CandidateIndex is not null))
            candidateResults[match.CandidateIndex!.Value] = candidateResults[match.CandidateIndex.Value] with { MatchedPlanet = match.Name };
        candidateResults = MarkSecondaryEclipses(candidateResults);
        candidateResults = candidateResults
            .Select((c, i) => c with
            {
                Interesting = IsInteresting(c),
                Transits = TransitCutouts.Build(processed, unbinned.Time, ToEphemeris(candidates[i]),
                    candidates.Where((_, j) => j != i).Select(ToEphemeris), c.EpochBtjd),
            })
            .ToList();

        var (displayTime, displayFlux, _) = Bin(processed.Time, processed.Flux, processed.FluxError, _options.DisplayBinMinutes / 1440.0);

        return new TransitResult
        {
            StarId = star.Id,
            StarName = star.Name,
            TicId = ticId,
            Mission = "TESS",
            Sectors = sectors.Select(s => s.Sector).Order().ToArray(),
            Points = time.Length,
            GeneratedAt = generatedAt,
            AnalysisVersion = Version,
            VettingModel = vetter?.Name,
            LightCurve = new TimeSeries(Round(displayTime, 5), Round(displayFlux, 6)),
            Periodogram = ReducePeriodogram(search.Periods.Values, search.Power.Values, _options.PeriodogramPoints),
            Candidates = candidateResults,
            KnownPlanets = known,
        };
    }

    /// <summary>
    /// True for a signal worth a closer look: no known planet and no secondary eclipse, a planet
    /// score of at least <see cref="TransitAnalysisOptions.InterestingScore"/>, and enough clean
    /// transits. The app highlights these; they are not discoveries.
    /// </summary>
    internal bool IsInteresting(TransitCandidateResult c) =>
        c.MatchedPlanet is null && c.SecondaryEclipseOf is null &&
        c.VettingScore >= _options.InterestingScore &&
        (c.CleanTransits ?? 0) >= _options.MinTransitsToScore;

    /// <summary>
    /// False for a "candidate" without a dip: the search sometimes returns one with no depth or
    /// signal-to-noise (zero, negative or not a number) after the real signals are masked. Such a
    /// candidate is noise and must not be shown or scored.
    /// </summary>
    internal static bool HasSignal(TransitCandidateResult candidate) =>
        candidate.DepthPpm > 0 && candidate.Snr > 0;

    private static TransitCandidateResult ToResult(TransitCandidate candidate, LightCurve processed, TransitDetectionConfig config)
    {
        // The pipeline's own validation, made with earlier signals masked; it is what the candidate was accepted on.
        var validation = candidate.Validation ?? TransitValidator.Validate(candidate, processed, config);
        var p = candidate.Parameters;

        // The engine reports the epoch modulo the period; report the first transit in the data.
        double firstTransit = p.Period > 0
            ? p.Epoch + Math.Ceiling((processed.Time[0] - p.Epoch) / p.Period) * p.Period
            : p.Epoch;

        // Centre the folded curve on the transit: phase 0.75 → −0.25.
        var folded = candidate.PhaseFoldedCurve.Time
            .Zip(candidate.PhaseFoldedCurve.Flux)
            .Where(x => double.IsFinite(x.Second))
            .Select(x => (Phase: x.First >= 0.5 ? x.First - 1 : x.First, Flux: x.Second))
            .OrderBy(x => x.Phase)
            .ToArray();

        return new TransitCandidateResult
        {
            PeriodDays = Finite(p.Period),
            EpochBtjd = Finite(firstTransit),
            DepthPpm = Finite(p.Depth * 1e6),
            DurationHours = Finite(p.Duration * 24),
            RadiusRatio = Finite(p.RadiusRatio),
            Snr = Finite(validation.Snr),
            OddEvenDepthRatio = Finite(validation.OddEvenDepthRatio),
            Score = Finite(validation.Score),
            Disposition = candidate.Disposition.ToString(),
            Warnings = validation.Warnings,
            Folded = new TimeSeries(Round(folded.Select(x => x.Phase).ToArray(), 5), Round(folded.Select(x => x.Flux).ToArray(), 6)),
        };
    }

    /// <summary>
    /// Vetting score of each candidate, computed as the training data was: on the 2-minute light
    /// curve, detrended with the biweight filter while all candidates are masked, with the number
    /// of its transits that have data and the number that are clean. The score is null without a
    /// model, for a candidate with fewer than <see cref="TransitAnalysisOptions.MinTransitsToScore"/>
    /// (clean) transits, and for one that cannot be measured.
    /// </summary>
    private (double? Score, int? Transits, int? Clean)[] Vet(LightCurve unbinned, Star star, TransitCandidate[] candidates)
    {
        var scores = new (double? Score, int? Transits, int? Clean)[candidates.Length];
        if (vetter is null || candidates.Length == 0)
            return scores;

        var detrended = VettingSampleBuilder.DetrendForVetting(unbinned, candidates.Select(c => c.Parameters).ToList());
        var stellar = HostStar(star);
        for (int i = 0; i < candidates.Length; i++)
        {
            try
            {
                var features = VettingFeatureExtractor.Extract(detrended, candidates[i].Parameters, stellar);
                int transits = (int)features[VettingFeatures.TransitCount];
                int clean = CleanTransits.Count(unbinned.Time, ToEphemeris(candidates[i]),
                    candidates.Where((_, j) => j != i).Select(ToEphemeris));
                int counted = _options.RequireCleanTransits ? clean : transits;
                scores[i] = (transits >= _options.MinTransitsToScore && counted >= _options.MinTransitsToScore
                    ? Math.Round(vetter.Probability(VettingFeatures.ToVector(features)), 3)
                    : null, transits, clean);
            }
            catch (ArgumentException)
            {
                // Too little data around this signal to measure it; leave it unscored.
            }
        }
        return scores;
    }

    private static Ephemeris ToEphemeris(TransitCandidate c) =>
        new(c.Parameters.Period, c.Parameters.Epoch, c.Parameters.Duration, c.Parameters.Depth);

    /// <summary>The host star for the vetting features: radius, mass and temperature from the catalogue.</summary>
    internal static StellarProperties? HostStar(Star star) =>
        star.Radius is null && star.Mass is null && star.Teff is null
            ? null
            : new StellarProperties(star.Teff ?? 0, star.Radius ?? 0, star.Mass ?? 0, 0, star.FeH ?? 0, SpectralType.G);

    internal IReadOnlyList<KnownPlanetMatch> MatchKnownPlanets(IEnumerable<Planet> planets,
        IReadOnlyList<TransitCandidateResult> candidates, double maxPeriod)
    {
        var ordered = planets.OrderBy(p => p.Period ?? double.MaxValue).ToArray();
        var matches = new KnownPlanetMatch?[ordered.Length];
        var used = new HashSet<int>();

        // First every planet at its own period, so that a harmonic of one planet cannot take the
        // candidate of another (resonant chains have periods in ratios like 2:1 and 3:1).
        for (int k = 0; k < ordered.Length; k++)
        {
            if (ordered[k].Period is not { } period || period <= 0)
                matches[k] = new KnownPlanetMatch(ordered[k].Name, null, MatchStatus.NoPeriod, null);
            else if (period <= maxPeriod && FindCandidate(candidates, used, c => IsRatio(c.PeriodDays, period, 1)) is var exact and >= 0)
            {
                used.Add(exact);
                matches[k] = new KnownPlanetMatch(ordered[k].Name, period, MatchStatus.Found, exact);
            }
        }

        // Then the rest at a harmonic, lowest order first. A planet whose period is too long to
        // see two transits can still be found at a fraction of it (HD 136352 c, 27.6 d, at a third).
        foreach (double ratio in _options.HarmonicRatios)
        {
            for (int k = 0; k < ordered.Length; k++)
            {
                if (matches[k] is not null) continue;
                double period = ordered[k].Period!.Value;
                if (period * ratio > maxPeriod) continue;
                int harmonic = FindCandidate(candidates, used, c => IsRatio(c.PeriodDays, period, ratio));
                if (harmonic < 0) continue;
                used.Add(harmonic);
                matches[k] = new KnownPlanetMatch(ordered[k].Name, period, MatchStatus.FoundAtHarmonic, harmonic);
            }
        }

        return matches.Select((m, k) => m ?? new KnownPlanetMatch(ordered[k].Name, ordered[k].Period,
            ordered[k].Period > maxPeriod ? MatchStatus.OutOfRange : MatchStatus.NotFound, null)).ToList();
    }

    /// <summary>
    /// Marks unmatched candidates that repeat a matched planet's period with a phase offset of
    /// one half: the planet's occultation behind the star, common for hot Jupiters in TESS data.
    /// </summary>
    internal List<TransitCandidateResult> MarkSecondaryEclipses(List<TransitCandidateResult> candidates)
    {
        var planets = candidates.Where(c => c.MatchedPlanet is not null).ToArray();
        return candidates.Select(c =>
        {
            if (c.MatchedPlanet is not null)
                return c;

            var primary = planets.FirstOrDefault(p =>
            {
                if (Math.Abs(c.PeriodDays / p.PeriodDays - 1) > _options.MatchTolerance)
                    return false;
                double offset = ((c.EpochBtjd - p.EpochBtjd) / p.PeriodDays % 1 + 1) % 1;
                return Math.Abs(offset - 0.5) < 0.05;
            });

            return primary is null ? c : c with { SecondaryEclipseOf = primary.MatchedPlanet };
        }).ToList();
    }

    /// <summary>True when the candidate's period is <paramref name="ratio"/> times the planet's, within the match tolerance.</summary>
    private bool IsRatio(double candidatePeriod, double planetPeriod, double ratio) =>
        Math.Abs(candidatePeriod / (planetPeriod * ratio) - 1) < _options.MatchTolerance;

    private static int FindCandidate(IReadOnlyList<TransitCandidateResult> candidates, HashSet<int> used, Func<TransitCandidateResult, bool> predicate)
    {
        for (int i = 0; i < candidates.Count; i++)
        {
            if (!used.Contains(i) && predicate(candidates[i]))
                return i;
        }

        return -1;
    }

    internal static (double[] Time, double[] Flux, double[] Error) Join(IEnumerable<SectorLightCurve> sectors)
    {
        var points = sectors
            .Select(s => s.Normalized())
            .SelectMany(n => n.Time.Select((t, i) => (Time: t, Flux: n.Flux[i], Error: n.FluxError[i])))
            .OrderBy(p => p.Time)
            .ToArray();
        return (points.Select(p => p.Time).ToArray(), points.Select(p => p.Flux).ToArray(), points.Select(p => p.Error).ToArray());
    }

    /// <summary>Averages consecutive points into bins of the given width (days); empty bins are dropped.</summary>
    internal static (double[] Time, double[] Flux, double[] Error) Bin(double[] time, double[] flux, double[] error, double width)
    {
        var bins = new List<(double Time, double Flux, double Error)>();
        int start = 0;
        while (start < time.Length)
        {
            // Compare bin numbers rather than edges, so rounding can never stall the loop.
            long bin = (long)Math.Floor((time[start] - time[0]) / width);
            int end = start;
            double sumT = 0, sumF = 0, sumE2 = 0;
            while (end < time.Length && (end == start || (long)Math.Floor((time[end] - time[0]) / width) == bin))
            {
                sumT += time[end];
                sumF += flux[end];
                sumE2 += error[end] * error[end];
                end++;
            }

            int n = end - start;
            bins.Add((sumT / n, sumF / n, Math.Sqrt(sumE2) / n));
            start = end;
        }

        return (bins.Select(b => b.Time).ToArray(), bins.Select(b => b.Flux).ToArray(), bins.Select(b => b.Error).ToArray());
    }

    /// <summary>Keeps the highest power in each of <paramref name="points"/> period buckets, so peaks survive.</summary>
    internal static TimeSeries ReducePeriodogram(double[] periods, double[] power, int points)
    {
        if (periods.Length <= points)
            return new TimeSeries(Round(periods, 5), Round(power.Select(Finite).ToArray(), 6));

        var x = new double[points];
        var y = new double[points];
        double perBucket = (double)periods.Length / points;
        for (int b = 0; b < points; b++)
        {
            int from = (int)(b * perBucket), to = Math.Min(periods.Length, (int)((b + 1) * perBucket));
            int best = from;
            for (int i = from; i < to; i++)
            {
                if (Finite(power[i]) > Finite(power[best]))
                    best = i;
            }

            x[b] = periods[best];
            y[b] = Finite(power[best]);
        }

        return new TimeSeries(Round(x, 5), Round(y, 6));
    }

    private static double Finite(double value) => double.IsFinite(value) ? value : 0;

    private static double[] Round(double[] values, int digits) => values.Select(v => Math.Round(Finite(v), digits)).ToArray();

    private static int OddAtLeast3(int n) => Math.Max(3, n % 2 == 0 ? n + 1 : n);
}
