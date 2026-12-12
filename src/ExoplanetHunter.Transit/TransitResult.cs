using ExoplanetHunter.Domain.Catalog;

namespace ExoplanetHunter.Transit;

/// <summary>
/// Precomputed transit search for one star: what the Transit Lab view shows. Served as JSON
/// by the API at /api/v2/Transits/{starId}. Times are BTJD (BJD − 2457000), flux is
/// normalised to 1, depths are in ppm and durations in hours.
/// </summary>
public sealed record TransitResult
{
    public required int StarId { get; init; }
    public required string StarName { get; init; }
    public required long TicId { get; init; }
    public required string Mission { get; init; }
    public required IReadOnlyList<int> Sectors { get; init; }
    public required int Points { get; init; }
    public required DateTimeOffset GeneratedAt { get; init; }

    /// <summary>
    /// <see cref="TransitAnalyzer.Version"/> that produced the result. 0 for results written
    /// before the field existed.
    /// </summary>
    public int AnalysisVersion { get; init; }

    /// <summary>
    /// Name of the vetting model that scored the candidates (<see cref="TransitCandidateResult.VettingScore"/>),
    /// or null when no model was used.
    /// </summary>
    public string? VettingModel { get; init; }

    /// <summary>Detrended light curve, binned for display.</summary>
    public required TimeSeries LightCurve { get; init; }

    /// <summary>BLS power against trial period (days), reduced for display.</summary>
    public required TimeSeries Periodogram { get; init; }

    public required IReadOnlyList<TransitCandidateResult> Candidates { get; init; }

    /// <summary>Catalogue planets of the star and whether the search found them.</summary>
    public required IReadOnlyList<KnownPlanetMatch> KnownPlanets { get; init; }
}

/// <summary>Two equally long arrays, e.g. time and flux, or period and power.</summary>
public sealed record TimeSeries(IReadOnlyList<double> X, IReadOnlyList<double> Y);

public sealed record TransitCandidateResult
{
    public required double PeriodDays { get; init; }
    public required double EpochBtjd { get; init; }
    public required double DepthPpm { get; init; }
    public required double DurationHours { get; init; }
    public required double RadiusRatio { get; init; }
    public required double Snr { get; init; }
    public required double OddEvenDepthRatio { get; init; }
    public required double Score { get; init; }

    /// <summary>
    /// Vetting model's probability (0–1) that the signal is a planet rather than an eclipsing
    /// binary, stellar activity or an instrument effect; null when no model was used or the
    /// signal could not be scored. See docs/transit-vetting-model.md.
    /// </summary>
    public double? VettingScore { get; init; }

    /// <summary>
    /// Transits of this candidate that have data, counted when it was vetted (null without a
    /// vetting model). A candidate with too few transits gets no <see cref="VettingScore"/>.
    /// </summary>
    public int? TransitsObserved { get; init; }

    /// <summary>
    /// Of <see cref="TransitsObserved"/>, the transits that are clean: fully covered, away from
    /// gaps and the ends of the data, and away from the other candidates' transits
    /// (<see cref="Vetting.CleanTransits"/>). Too few and there is no <see cref="VettingScore"/>.
    /// </summary>
    public int? CleanTransits { get; init; }

    public required string Disposition { get; init; }
    public required IReadOnlyList<string> Warnings { get; init; }

    /// <summary>Light curve folded on the period: phase 0–1 (transit at 0) against flux.</summary>
    public required TimeSeries Folded { get; init; }

    /// <summary>Name of the catalogue planet this candidate corresponds to, if any.</summary>
    public string? MatchedPlanet { get; init; }

    /// <summary>
    /// Set when the signal has the period of a found planet but sits half an orbit after its
    /// transits: the planet passing behind its star (secondary eclipse), not another planet.
    /// </summary>
    public string? SecondaryEclipseOf { get; init; }

    /// <summary>
    /// An unmatched signal with a high planet score and enough clean transits, which the app
    /// highlights (<see cref="TransitAnalyzer"/>, <see cref="TransitAnalysisOptions.InterestingScore"/>).
    /// Not a discovery: a real planet needs follow-up observations.
    /// </summary>
    public bool Interesting { get; init; }

    /// <summary>
    /// The light curve around each transit (<see cref="TransitCutouts"/>), for the app's
    /// transit-by-transit view and zoom. Empty in results written before analysis version 8.
    /// </summary>
    public IReadOnlyList<TransitCutout> Transits { get; init; } = [];
}

/// <summary>
/// The detrended light curve around one transit, binned to 10 minutes: x in hours from the
/// predicted mid-transit, y relative flux. <paramref name="Number"/> counts transits from the first
/// one in the data (0, 1, 2 …), so odd and even transits can be told apart; <paramref name="Clean"/>
/// is as in <see cref="Vetting.CleanTransits"/>.
/// </summary>
public sealed record TransitCutout(double EpochBtjd, int Number, bool Clean, TimeSeries Points);

public sealed record KnownPlanetMatch(string Name, double? PeriodDays, string Status, int? CandidateIndex);

public static class MatchStatus
{
    public const string Found = "found";
    public const string FoundAtHarmonic = "found-at-harmonic";
    public const string NotFound = "not-found";

    /// <summary>The period is too long for the observed time span to show two transits.</summary>
    public const string OutOfRange = "out-of-range";
    public const string NoPeriod = "no-period";
}

/// <summary>Item of /api/v2/Transits: one analysed star, with a summary of its candidates.</summary>
public sealed record TransitIndexEntry(int StarId, string StarName, long TicId, IReadOnlyList<int> Sectors,
    int Candidates, int KnownPlanetsFound, int KnownPlanets, DateTimeOffset GeneratedAt)
{
    /// <summary>Vetting model that scored the candidates, or null.</summary>
    public string? VettingModel { get; init; }

    /// <summary>Highest planet score among the unmatched signals (no known planet, no secondary eclipse), or null.</summary>
    public double? TopUnmatchedScore { get; init; }

    /// <summary>Candidates with <see cref="TransitCandidateResult.Interesting"/>.</summary>
    public int InterestingCandidates { get; init; }

    /// <summary>Every candidate in short, for the app's list of all candidates.</summary>
    public IReadOnlyList<CandidateSummary> CandidateList { get; init; } = [];

    /// <summary>
    /// Right ascension in hours, declination in degrees and distance in parsecs (the catalogue's
    /// units), so the app's star map can place the star; null when unknown.
    /// </summary>
    public double? Ra { get; init; }
    public double? Dec { get; init; }
    public double? Distance { get; init; }

    /// <summary>The index entry of one result, with the star's position from the catalogue when given.</summary>
    public static TransitIndexEntry From(TransitResult r, Star? star) =>
        From(r) with { Ra = star?.Ra, Dec = star?.Dec, Distance = star?.Distance };

    /// <summary>The index entry of one result.</summary>
    public static TransitIndexEntry From(TransitResult r)
    {
        var unmatched = r.Candidates.Where(c => c.MatchedPlanet is null && c.SecondaryEclipseOf is null && c.VettingScore is not null);
        return new TransitIndexEntry(r.StarId, r.StarName, r.TicId, r.Sectors, r.Candidates.Count,
            r.KnownPlanets.Count(k => k.Status is MatchStatus.Found or MatchStatus.FoundAtHarmonic), r.KnownPlanets.Count, r.GeneratedAt)
        {
            VettingModel = r.VettingModel,
            TopUnmatchedScore = unmatched.Select(c => c.VettingScore).Max(),
            InterestingCandidates = r.Candidates.Count(c => c.Interesting),
            CandidateList = r.Candidates.Select((c, i) => new CandidateSummary(
                i, Math.Round(c.PeriodDays, 5), Math.Round(c.DepthPpm), Math.Round(c.DurationHours, 2), Math.Round(c.Snr, 1),
                c.VettingScore, c.TransitsObserved, c.CleanTransits, c.MatchedPlanet, c.SecondaryEclipseOf, c.Interesting)).ToArray(),
        };
    }
}

/// <summary>One candidate in <see cref="TransitIndexEntry.CandidateList"/>; <paramref name="Index"/> is its place in the star's result.</summary>
public sealed record CandidateSummary(int Index, double PeriodDays, double DepthPpm, double DurationHours, double Snr,
    double? VettingScore, int? TransitsObserved, int? CleanTransits, string? MatchedPlanet, string? SecondaryEclipseOf, bool Interesting);
