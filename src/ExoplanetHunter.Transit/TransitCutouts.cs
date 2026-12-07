using CSharpNumerics.Engines.Exoplanet.Data;
using ExoplanetHunter.Transit.Vetting;

namespace ExoplanetHunter.Transit;

/// <summary>
/// Cuts the light curve around each transit of a candidate, so the app can show transits one by
/// one and zoom in on them: the 30-minute display curve has only a few points per transit.
/// </summary>
public static class TransitCutouts
{
    /// <summary>Transits per candidate, the first ones in the data: enough to judge, small enough for the result file.</summary>
    public const int MaxTransits = 20;

    /// <summary>Half-width of a cutout, in transit durations.</summary>
    public const double HalfWidthDurations = 3;

    /// <summary>Smallest half-width, so very short transits still show their surroundings.</summary>
    public const double MinHalfWidthDays = 0.1;

    /// <summary>Fewest points a cutout needs to be kept.</summary>
    public const int MinPoints = 3;

    /// <summary>
    /// Cutouts of the transits of <paramref name="candidate"/> from <paramref name="binned"/> (the
    /// detrended 10-minute curve of the search). Clean flags come from the 2-minute times
    /// <paramref name="unbinnedTime"/>; <paramref name="firstTransit"/> is transit number 0.
    /// </summary>
    public static IReadOnlyList<TransitCutout> Build(LightCurve binned, IReadOnlyList<double> unbinnedTime,
        Ephemeris candidate, IEnumerable<Ephemeris> others, double firstTransit)
    {
        if (candidate.Period <= 0 || candidate.Duration <= 0 || binned.Time.Length == 0)
            return [];

        double halfWidth = Math.Max(HalfWidthDurations * candidate.Duration, MinHalfWidthDays);
        var cutouts = new List<TransitCutout>();
        foreach (var (tc, clean) in CleanTransits.Evaluate(unbinnedTime, candidate, others))
        {
            int lo = LowerBound(binned.Time, tc - halfWidth), hi = LowerBound(binned.Time, tc + halfWidth);
            var x = new List<double>(hi - lo);
            var y = new List<double>(hi - lo);
            for (int i = lo; i < hi; i++)
            {
                if (!double.IsFinite(binned.Flux[i])) continue;
                x.Add(Math.Round((binned.Time[i] - tc) * 24, 3));
                y.Add(Math.Round(binned.Flux[i], 6));
            }
            if (x.Count < MinPoints) continue;

            int number = (int)Math.Round((tc - firstTransit) / candidate.Period);
            cutouts.Add(new TransitCutout(Math.Round(tc, 5), number, clean, new TimeSeries(x, y)));
            if (cutouts.Count == MaxTransits) break;
        }
        return cutouts;
    }

    private static int LowerBound(double[] values, double value)
    {
        int lo = 0, hi = values.Length;
        while (lo < hi)
        {
            int mid = (lo + hi) / 2;
            if (values[mid] < value) lo = mid + 1; else hi = mid;
        }
        return lo;
    }
}
