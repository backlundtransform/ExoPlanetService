using CSharpNumerics.Engines.Exoplanet.Data;
using CSharpNumerics.Engines.Exoplanet.Enums;
using ExoplanetHunter.Transit.Vetting;

namespace ExoplanetHunter.Transit.Tests;

[TestClass]
public sealed class TransitCutoutsTests
{
    private static double[] Grid(double step, double from, double to) =>
        Enumerable.Range(0, (int)Math.Round((to - from) / step) + 1).Select(i => from + i * step).ToArray();

    private static LightCurve Curve(double[] time) =>
        new(time, time.Select(_ => 1.0).ToArray(), time.Select(_ => 1e-4).ToArray(), new int[time.Length],
            new LightCurveMetadata("TIC 1", "TESS", 0, CadenceType.Short));

    [TestMethod]
    public void Build_CutsAroundEachTransitInHoursAndNumbersThem()
    {
        var binned = Curve(Grid(10.0 / 1440, 0, 27));
        var unbinned = Grid(2.0 / 1440, 0, 27);
        var candidate = new Ephemeris(Period: 3, Epoch: -2, Duration: 0.1); // transits at 1, 4, …, 25

        var cutouts = TransitCutouts.Build(binned, unbinned, candidate, [], firstTransit: 1);

        Assert.HasCount(9, cutouts);
        CollectionAssert.AreEqual(Enumerable.Range(0, 9).ToArray(), cutouts.Select(c => c.Number).ToArray());
        Assert.AreEqual(4, cutouts[1].EpochBtjd, 1e-9);
        // ±3 durations = ±7.2 h, in hours from mid-transit.
        Assert.IsTrue(cutouts[1].Points.X.All(x => Math.Abs(x) <= 7.2 + 1e-9));
        Assert.IsGreaterThan(40, cutouts[1].Points.X.Count);
        Assert.IsTrue(cutouts.All(c => c.Clean));
    }

    [TestMethod]
    public void Build_MarksTransitsInGapsAndKeepsAtMostTwenty()
    {
        var time = Grid(10.0 / 1440, 0, 27).Where(t => t < 9.5 || t > 10.5).ToArray(); // the transit at 10 falls in a gap
        var cutouts = TransitCutouts.Build(Curve(time), time, new Ephemeris(3, 1, 0.1), [], firstTransit: 1);

        Assert.IsFalse(cutouts.Any(c => Math.Abs(c.EpochBtjd - 10) < 1e-6), "no data, no cutout");
        Assert.AreEqual(4, cutouts[3].Number, "numbering skips the missing transit");

        var many = TransitCutouts.Build(Curve(Grid(10.0 / 1440, 0, 27)), Grid(2.0 / 1440, 0, 27), new Ephemeris(0.5, 0.25, 0.04), [], 0.25);
        Assert.HasCount(TransitCutouts.MaxTransits, many);
    }
}
