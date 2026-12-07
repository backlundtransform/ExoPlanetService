namespace ExoplanetHunter.Transit.Vetting;

/// <summary>A transit signal by its ephemeris: period, a transit time (BTJD) and duration in days, and its depth (relative flux).</summary>
public readonly record struct Ephemeris(double Period, double Epoch, double Duration, double Depth = 0);

/// <summary>
/// Counts the transits of a candidate that the data shows cleanly: covered, away from gaps and
/// the ends of the data, not overlapping another candidate's transit and not beside a much deeper one.
/// </summary>
/// <remarks>
/// A per-transit inspection of the unmatched signals that the vetting model scored highest
/// (docs/transit-vetting-model.md) found that each was two or three events joined into one
/// period: a single transit of a known planet, a dip at a gap or a sector end where the
/// background rises, a transit with only a fifth of its points, or the ripple a detrending filter
/// leaves beside a deep transit. Real planets with as few transits had every one clean. The TOIs
/// the model learned from hold almost no such signals, because TESS's own pipeline had removed
/// them, so the model cannot learn to recognise them; a candidate with too few clean transits is
/// therefore left unscored.
///
/// The limits were set on that first run (2026-11-29): a first version (90 % coverage, 0.25 d
/// from gaps, a wide margin around every other candidate) left 11 known planets unscored, mostly
/// in compact multi-planet systems; these limits keep all but one of them and still leave the
/// false signals unscored.
/// </remarks>
public static class CleanTransits
{
    /// <summary>Share of the transit's expected points that must have data.</summary>
    public const double MinCoverage = 0.8;

    /// <summary>
    /// Distance from the transit centre to the nearest gap or end of the data, in durations: a
    /// full duration between the transit's edge and the gap, where the flux often ramps.
    /// </summary>
    public const double MinEdgeDurations = 1.5;

    /// <summary>A pause longer than this many cadences splits the data into segments.</summary>
    public const int GapCadences = 10;

    /// <summary>
    /// A transit beside one at least this many times deeper is disturbed by it: a detrending
    /// filter leaves a ripple there (seen 0.3 d from HD 189733 b's 2.4 % transits).
    /// </summary>
    public const double DeepNeighbourRatio = 5;

    /// <summary>
    /// How far beside a much deeper transit (beyond both half-durations) the ripple reaches.
    /// Capped at a quarter of the deeper candidate's period.
    /// </summary>
    public const double DeepNeighbourMarginDays = 0.5;

    /// <summary>
    /// Clean transits of <paramref name="candidate"/> in the sorted times <paramref name="time"/>
    /// (2-minute data, bad points removed); <paramref name="others"/> are the star's other candidates.
    /// </summary>
    public static int Count(IReadOnlyList<double> time, Ephemeris candidate, IEnumerable<Ephemeris> others) =>
        Evaluate(time, candidate, others).Count(t => t.Clean);

    /// <summary>
    /// Every transit time of <paramref name="candidate"/> within the data, in order, and whether it
    /// is clean. Transits in gaps are included (not clean), so callers can number them.
    /// </summary>
    public static IReadOnlyList<(double Time, bool Clean)> Evaluate(IReadOnlyList<double> time, Ephemeris candidate, IEnumerable<Ephemeris> others)
    {
        var result = new List<(double, bool)>();
        if (time.Count < 2 || candidate.Period <= 0 || candidate.Duration <= 0)
            return result;

        double cadence = MedianStep(time);
        var segments = Segments(time, GapCadences * cadence);
        var neighbours = others.Where(o => o.Period > 0).ToArray();
        double expected = candidate.Duration / cadence;
        double first = time[0], last = time[^1];

        long n0 = (long)Math.Ceiling((first - candidate.Duration / 2 - candidate.Epoch) / candidate.Period);
        for (long n = n0; ; n++)
        {
            double tc = candidate.Epoch + n * candidate.Period;
            if (tc - candidate.Duration / 2 > last)
                break;
            result.Add((tc, IsClean(time, tc, candidate, segments, neighbours, expected)));
        }
        return result;
    }

    private static bool IsClean(IReadOnlyList<double> time, double tc, Ephemeris candidate,
        List<(double Start, double End)> segments, Ephemeris[] neighbours, double expected)
    {
        if (PointsWithin(time, tc, candidate.Duration / 2) < MinCoverage * expected)
            return false;
        var segment = segments.FirstOrDefault(s => s.Start <= tc && tc <= s.End);
        double minEdge = MinEdgeDurations * candidate.Duration;
        if (segment == default || tc - segment.Start < minEdge || segment.End - tc < minEdge)
            return false;
        return !neighbours.Any(o => NearTransit(tc, candidate, o));
    }

    /// <summary>The transit at <paramref name="tc"/> overlaps one of <paramref name="other"/>, or sits beside a much deeper one.</summary>
    private static bool NearTransit(double tc, Ephemeris candidate, Ephemeris other)
    {
        double offset = tc - other.Epoch;
        offset -= Math.Round(offset / other.Period) * other.Period;
        bool deep = other.Depth >= DeepNeighbourRatio * candidate.Depth && other.Depth > 0;
        double margin = deep ? Math.Min(DeepNeighbourMarginDays, other.Period / 4) : 0;
        return Math.Abs(offset) < (candidate.Duration + other.Duration) / 2 + margin;
    }

    private static int PointsWithin(IReadOnlyList<double> time, double centre, double halfWidth)
    {
        int lo = LowerBound(time, centre - halfWidth), hi = LowerBound(time, centre + halfWidth);
        return hi - lo;
    }

    private static int LowerBound(IReadOnlyList<double> time, double value)
    {
        int lo = 0, hi = time.Count;
        while (lo < hi)
        {
            int mid = (lo + hi) / 2;
            if (time[mid] < value) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    private static List<(double Start, double End)> Segments(IReadOnlyList<double> time, double gap)
    {
        var segments = new List<(double, double)>();
        double start = time[0];
        for (int i = 1; i < time.Count; i++)
        {
            if (time[i] - time[i - 1] > gap)
            {
                segments.Add((start, time[i - 1]));
                start = time[i];
            }
        }
        segments.Add((start, time[^1]));
        return segments;
    }

    private static double MedianStep(IReadOnlyList<double> time)
    {
        var steps = new double[time.Count - 1];
        for (int i = 1; i < time.Count; i++) steps[i - 1] = time[i] - time[i - 1];
        Array.Sort(steps);
        return Math.Max(steps[steps.Length / 2], 1e-6);
    }
}
