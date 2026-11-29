using ExoplanetHunter.Transit.Vetting;

namespace ExoplanetHunter.Transit.Tests;

[TestClass]
public sealed class CleanTransitsTests
{
    private const double Cadence = 2.0 / 1440;

    /// <summary>2-minute times from 0 to 13 d and from 14.5 to 27 d, without the given ranges.</summary>
    private static double[] Times(params (double From, double To)[] holes) =>
        Enumerable.Range(0, (int)(27 / Cadence) + 1).Select(i => i * Cadence)
            .Where(t => t <= 13 || t >= 14.5)
            .Where(t => !holes.Any(h => t >= h.From && t < h.To))
            .ToArray();

    [TestMethod]
    public void Count_SkipsTransitsInGaps()
    {
        // Transits at 1, 4, …, 25: the one at 13 is at the end of the first segment, half covered.
        int clean = CleanTransits.Count(Times(), new Ephemeris(3, 1, 0.1), []);

        Assert.AreEqual(8, clean);
    }

    [TestMethod]
    public void Count_SkipsTransitsNearTheEnds()
    {
        // 0.1 d after the start: fully covered, but too close to the end of the data.
        int clean = CleanTransits.Count(Times(), new Ephemeris(6, 0.1, 0.1), []);

        Assert.AreEqual(4, clean); // 6.1, 12.1, 18.1, 24.1
    }

    [TestMethod]
    public void Count_SkipsPartlyCoveredTransits()
    {
        // 8 missing cadences in the transit at 4: not a gap (fewer than 10), but under 90 % covered.
        var time = Times((3.99, 3.99 + 8 * Cadence));

        Assert.AreEqual(7, CleanTransits.Count(time, new Ephemeris(3, 1, 0.1), []));
    }

    [TestMethod]
    public void Count_SkipsTransitsBesideAnotherCandidate()
    {
        var candidate = new Ephemeris(3, 1, 0.1);

        // 0.3 d from every transit of a candidate with the same period: inside the ripple a detrending filter leaves.
        Assert.AreEqual(0, CleanTransits.Count(Times(), candidate, [new Ephemeris(3, 1.3, 0.1)]));

        // A 0.5-day planet 0.25 d away: the margin is capped at a tenth of its period, so it does not blank everything.
        Assert.AreEqual(8, CleanTransits.Count(Times(), candidate, [new Ephemeris(0.5, 1.25, 0.05)]));
    }
}
