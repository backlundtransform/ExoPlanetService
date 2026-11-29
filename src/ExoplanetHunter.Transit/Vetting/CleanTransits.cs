namespace ExoplanetHunter.Transit.Vetting;

/// <summary>A transit signal by its ephemeris: period, first transit (BTJD) and duration, in days.</summary>
public readonly record struct Ephemeris(double Period, double Epoch, double Duration);

/// <summary>
/// Counts the transits of a candidate that the data shows cleanly: fully covered, away from gaps
/// and the ends of the data, and away from the transits of the star's other candidates.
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
/// </remarks>
public static class CleanTransits
{
    /// <summary>Share of the transit's expected points that must have data.</summary>
    public const double MinCoverage = 0.9;

    /// <summary>Distance from the transit centre to the nearest gap or end of the data.</summary>
    public const double MinEdgeDays = 0.25;

    /// <summary>A pause longer than this many cadences splits the data into segments.</summary>
    public const int GapCadences = 10;

    /// <summary>
    /// How far beside another candidate's transit (beyond both half-durations) a transit is
    /// still disturbed: a detrending filter leaves a ripple there. Capped at a tenth of the
    /// other period, so a short-period planet does not blank out the whole light curve.
    /// </summary>
    public const double NeighbourMarginDays = 0.25;

    /// <summary>
    /// Clean transits of <paramref name="candidate"/> in the sorted times <paramref name="time"/>
    /// (2-minute data, bad points removed); <paramref name="others"/> are the star's other candidates.
    /// </summary>
    public static int Count(IReadOnlyList<double> time, Ephemeris candidate, IEnumerable<Ephemeris> others)
    {
        if (time.Count < 2 || candidate.Period <= 0 || candidate.Duration <= 0)
            return 0;

        double cadence = MedianStep(time);
        var segments = Segments(time, GapCadences * cadence);
        var neighbours = others.Where(o => o.Period > 0).ToArray();
        double expected = candidate.Duration / cadence;
        double first = time[0], last = time[^1];

        int clean = 0;
        long n0 = (long)Math.Ceiling((first - candidate.Duration / 2 - candidate.Epoch) / candidate.Period);
        for (long n = n0; ; n++)
        {
            double tc = candidate.Epoch + n * candidate.Period;
            if (tc - candidate.Duration / 2 > last)
                break;

            if (PointsWithin(time, tc, candidate.Duration / 2) < MinCoverage * expected)
                continue;
            var segment = segments.FirstOrDefault(s => s.Start <= tc && tc <= s.End);
            if (segment == default || tc - segment.Start < MinEdgeDays || segment.End - tc < MinEdgeDays)
                continue;
            if (neighbours.Any(o => NearTransit(tc, candidate.Duration, o)))
                continue;
            clean++;
        }
        return clean;
    }

    private static bool NearTransit(double tc, double duration, Ephemeris other)
    {
        double offset = tc - other.Epoch;
        offset -= Math.Round(offset / other.Period) * other.Period;
        double margin = Math.Max(Math.Max(duration, other.Duration), Math.Min(NeighbourMarginDays, other.Period / 10));
        return Math.Abs(offset) < (duration + other.Duration) / 2 + margin;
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
