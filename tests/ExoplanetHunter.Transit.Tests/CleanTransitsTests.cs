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
    public void Evaluate_ListsEveryTransitWithItsFlag()
    {
        var transits = CleanTransits.Evaluate(Times(), new Ephemeris(3, 1, 0.1), []);

        Assert.HasCount(9, transits); // 1, 4, …, 25, including the half-covered one at 13
        Assert.IsFalse(transits.Single(t => Math.Abs(t.Time - 13) < 1e-9).Clean);
        Assert.AreEqual(8, transits.Count(t => t.Clean));
    }

    [TestMethod]
    public void Count_SkipsTransitsNearTheEnds()
    {
        // 0.1 d after the start: fully covered, but less than 1.5 durations (0.15 d) from the end of the data.
        int clean = CleanTransits.Count(Times(), new Ephemeris(6, 0.1, 0.1), []);

        Assert.AreEqual(4, clean); // 6.1, 12.1, 18.1, 24.1
    }

    [TestMethod]
    public void Count_SkipsPartlyCoveredTransits()
    {
        // Two holes of 8 cadences in the transit at 4: not gaps (fewer than 10 each), but under 80 % covered.
        var time = Times((3.96, 3.96 + 8 * Cadence), (4.01, 4.01 + 8 * Cadence));

        Assert.AreEqual(7, CleanTransits.Count(time, new Ephemeris(3, 1, 0.1), []));
    }

    [TestMethod]
    public void Count_SkipsTransitsOverlappingOrBesideADeeperCandidate()
    {
        var candidate = new Ephemeris(3, 1, 0.1, Depth: 0.001);

        // Overlapping another candidate's transits.
        Assert.AreEqual(0, CleanTransits.Count(Times(), candidate, [new Ephemeris(3, 1.05, 0.1, 0.001)]));

        // 0.3 d from a planet of similar depth: separate transits, both clean (compact multi-planet systems).
        Assert.AreEqual(8, CleanTransits.Count(Times(), candidate, [new Ephemeris(3, 1.3, 0.1, 0.003)]));

        // 0.3 d from transits 20 times deeper: inside the ripple a detrending filter leaves (HD 189733 b).
        Assert.AreEqual(0, CleanTransits.Count(Times(), candidate, [new Ephemeris(3, 1.3, 0.1, 0.02)]));

        // A deep 0.5-day planet 0.25 d away: the margin is capped at a quarter of its period, so it does not blank everything.
        Assert.AreEqual(8, CleanTransits.Count(Times(), candidate, [new Ephemeris(0.5, 1.25, 0.05, 0.02)]));
    }
}
