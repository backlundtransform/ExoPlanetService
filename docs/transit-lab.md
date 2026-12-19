# Transit Lab

Transit Lab searches TESS light curves of known planet hosts for transits, then shows
what it found next to the planets in the catalogue. The goal is to show how planets are
found, not to discover new ones.

The analysis is precomputed and does not run in Azure:

1. A GitHub Actions job runs every week ([`.github/workflows/transit.yml`](../.github/workflows/transit.yml)).
2. The job writes one JSON file per star to [`data/transit/`](../data/transit/).
3. Once the results pull request is merged, the API picks the files up from GitHub within a
   day, and the web app draws them at `/astro3d/transit`.

## Weekly run

| | |
|---|---|
| When | Mondays 03:00 UTC, or manually from *Actions → Transit Lab → Run workflow* |
| Manual options | `only`: one star by name. `force`: analyse again even when nothing changed |
| Stars | [`data/transit/targets.json`](../data/transit/targets.json), 94 known systems |
| Catalogue | [`data/catalog.json.gz`](../data/catalog.json.gz), for star ids and known planets |
| Output | `data/transit/<starId>.json` per star, plus `data/transit/index.json` (every star, with its highest unmatched planet score, its interesting candidates and a short summary of each candidate for the app's list of all candidates) |
| Delivery | A pull request from the branch `transit-results`, with a summary table |
| Time | About 20–40 minutes for a run that analyses every star (most of it downloads); a few minutes when little changed |
| Cost | Nothing: the repository is public, so Actions minutes are free; nothing runs in Azure |

### Steps for each star

1. **Find the star.** Look the star up by name in the catalogue, then find its TIC id in the
   NASA Exoplanet Archive (`pscomppars.tic_id`).
2. **Find the light curves.** Ask MAST for the star's TESS 2-minute light curves from the SPOC
   pipeline (`*_lc.fits`).
3. **Choose sectors.** Keep the longest run of consecutive sectors, at most 3 sectors (about
   80 days). When runs are equally long, keep the most recent one.

   Sectors years apart are not combined: the number of trial periods needed grows with the
   time span, so a long gap would need far more of them.
4. **Skip if nothing changed.** If the previous result used the same sectors, the same catalogue
   planets and the same analysis version, keep it and go to the next star.

   Most weeks no new data arrives, so the files and git stay unchanged.
5. **Download and analyse.** Download the FITS files and run the analysis described below. The
   downloads are cached between runs with `actions/cache` and pruned after 180 days.

If a star fails, its previous result is kept and the run continues; a MAST outage is one way
this happens. The job fails only if every star fails. When any result changed, the job opens a
pull request or updates the open one; when nothing changed, it does nothing.

> **Before the first run:** turn on *Settings → Actions → General → Allow GitHub Actions to
> create and approve pull requests*.
>
> A pull request opened by the job does not start the **API** workflow, because GitHub does not
> run workflows for PRs created with the job's own token. Close and reopen the pull request to
> start CI.

### Publishing

Merging the pull request is enough: no deploy is needed.

With `Transit:Refresh:Enabled`, the API checks `data/transit/index.json` on the `master`
branch once a day, using raw.githubusercontent.com. It downloads only the stars whose
`generatedAt` changed and saves them under `Transit:Refresh:StoragePath`, which survives
restarts and deploys. It then serves them from there. The code is in
[`TransitRefreshService`](../src/ExoplanetHunter.Api/Transit/TransitRefreshService.cs).

A day with no change costs one request of about 10 KB. Merged results are therefore live within
a day.

The refresh has these safeguards:

- **A broken or empty download is rejected**, and the current results stay.
- **Newer bundled results are kept.** If the deployment ships newer results than `master`, as
  after a deploy from another branch, the API keeps serving the bundled ones.
- **Stars removed from the index are removed** from storage too.

Without the setting, the API serves the copy shipped with the deployment (`Data/transit/`).

**Production app settings (Azure App Service → Configuration):**

| Setting | Value |
|---|---|
| `Transit__Refresh__Enabled` | `true` |
| `Transit__Refresh__StoragePath` | `D:\home\data\transit` |

Optional settings are `Transit__Refresh__Interval` (default `1.00:00:00`) and
`Transit__Refresh__SourceUrl`.

## The analysis

The search uses `TransitDetectionPipeline` from the NuGet package
[CSharpNumerics.Engines](https://www.nuget.org/packages/CSharpNumerics.Engines) (1.4.0), wrapped
by [`TransitAnalyzer`](../src/ExoplanetHunter.Transit/TransitAnalyzer.cs).

1. **Clean.** Read `PDCSAP_FLUX` from each sector. Keep only points with `QUALITY = 0` and finite
   values, then divide each sector by its median. Sectors are joined into one light curve, with
   time in BTJD (BJD − 2457000).
2. **Bin.** Average the points into 10-minute bins. A three-sector light curve then has about
   10,000 points instead of 60,000.
3. **Detrend.** Divide the curve by a running median about 17 hours wide (101 bins). The window
   removes stellar variability and slow instrument drifts, but is much wider than a transit, so
   it keeps the transits.
4. **Search with BLS (Box Least Squares).** Fold the light curve on 20,000 trial periods,
   from 0.3 days to half the observed span (at most 100 days). The trial periods are spaced
   evenly in frequency (1/period), not in period. A period error then shifts the transits by
   the same amount over the data whatever the period, so short periods are sampled as finely
   as long ones. For each trial period, BLS finds the box-shaped dip that best fits the folded
   curve. The strongest period is then refined on a finer grid of 400 frequencies around the
   peak.

   Only dips count: a box brighter than the rest of the curve scores nothing (from analysis
   version 9). The BLS signal residue is two-sided, and once the dips of stellar variability
   are masked (step 7) its bright half is left. Before version 9 a search could lock on to that
   bright half, report a negative depth and stop, before a weaker transit was reached. LTT 1445
   A b was lost this way when TESS sector 109 was added: the variability at 1.4 days (probably
   the companions LTT 1445 B and C, in the same pixels) left a brightening stronger than b's
   transits.

   Requiring at least two transits in the data is what sets the longest period.
5. **Fit.** At the best period, fit the transit epoch, depth, duration and radius ratio Rp/R★,
   where depth ≈ (Rp/R★)².
6. **Validate.** A signal is accepted as a candidate only if it passes the checks marked
   *reject* below. The other checks lower the candidate's score and add a warning, which is
   shown on the candidate card.

   | Check | Rule | On failure |
   |---|---|---|
   | Signal-to-noise | SNR = depth / σ × √N(in-transit points) must be at least 7 | Reject |
   | Depth | At least 100 ppm | Reject |
   | Period | Inside the search range | Reject |
   | Odd and even transits | Depths within a factor of 2. Unequal depths suggest an eclipsing binary at twice the period | Warning |
   | Duration | Shorter than 20 % of the period | Warning |
   | Secondary eclipse | Shallower than 30 % of the transit; a deeper one suggests an eclipsing binary | Warning |

7. **Repeat.** Mask the found transits (±1 duration around each) and search again, up to 3
   candidates. A rejected signal is masked as well, so a strong false signal cannot hide a
   weaker real one. A candidate without a dip (depth or signal-to-noise zero, negative or not a
   number), which the search can return once the real signals are masked, is dropped.
8. **Compare with the catalogue.** Compare the candidates with the planets the catalogue lists
   for the star:

   | Status | Meaning |
   |---|---|
   | `found` | A candidate's period is within 1 % of the planet's period |
   | `found-at-harmonic` | A candidate is at 2, 3, 4 or 5 times the period or that fraction of it, where BLS often locks on (TOI-700 c and HD 136352 c were found at a third). A planet whose period is too long for two transits can still be found at a fraction of it |
   | `not-found` | No candidate matches. The planet is often too small or shallow for the noise, or it does not transit |
   | `out-of-range` | The period is longer than half the observed span, so two transits cannot be seen |
   | `no-period` | The catalogue has no period for the planet |

   Every planet is first compared at its own period and only then at harmonics, so a harmonic of
   one planet cannot take the candidate of another in a resonant chain.

   Each candidate is matched to at most one planet.
9. **Mark secondary eclipses.** A candidate with the same period as a found planet but half an
   orbit later is marked as that planet's secondary eclipse: the planet passing behind its star.
   WASP-18 b's secondary eclipse shows up this way.

   A candidate that matches nothing is shown as an *unmatched signal*. It is usually noise,
   stellar activity or an instrument effect, and is not a claimed discovery.
10. **Score.** The vetting model in `data/transit/model/vetter.bin` gives each candidate a
    *planet score*: the probability, from 0 to 1, that the signal is a planet rather than an
    eclipsing binary, stellar activity or an instrument effect. It is a random forest trained on
    about 2,300 TESS candidates that astronomers have checked; see
    [transit-vetting-model.md](transit-vetting-model.md).

    The score is computed the way the model was trained: on the 2-minute light curve (not the
    10-minute bins of the search), detrended with a biweight filter while all candidates are
    masked, from the 19 vetting features and the star's mass, radius and temperature in the
    catalogue. The app shows it on the candidate card as "looks like a planet" (0.7 and above),
    "uncertain" or "looks like a false positive" (below 0.4), but not for a secondary eclipse.

    A candidate with fewer than 3 transits in the data gets no score; the card says so and the
    result records the count (`transitsObserved`). The model learned from TOIs, which TESS's own
    pipeline had already screened for instrument effects, and it cannot tell a planet from an
    artefact seen once or twice. In the first scored run, unmatched signals with 0–5 transits
    averaged 0.6 while those with 6 or more averaged 0.24, and known planets were barely affected
    (3 of 96 had fewer than 3 transits).

    Only **clean** transits count towards the 3 (`cleanTransits` in the result, `CleanTransits`
    in the code): at least 80 % of the transit's points have data, its centre is at least 1.5
    durations from a gap (more than 10 missing cadences) or the end of the data, it does not
    overlap another candidate's transit, and it is not within 0.5 d (at most a quarter of that
    period) of a transit at least 5 times deeper. A per-transit look at the unmatched signals the model
    scored highest (2026-11-29) found each was two or three such events joined into one period: a
    single transit of a known long-period planet, dips at gaps where the background rises, a
    transit with a fifth of its points, the ripple beside a deep transit. Real planets with as few
    transits had them all clean. The card then says how many of the transits are clean. A first
    version of the limits (90 %, 0.25 d, a margin around every other candidate) left 11 known
    planets unscored, mostly in compact multi-planet systems; these leave one (HD 108236 e, with
    two complete transits).

    A candidate is **interesting** (`interesting` in the result) when it matches no known planet
    and is no secondary eclipse, scores 0.7 or more and has at least 3 clean transits. The app
    marks it with a gold "Interesting" badge on the card and in the lists, the list of all
    candidates (`/transit/candidates`) can show only these, and the weekly summary lists them
    first. It means "worth a closer look", not a discovery.

    The result records the model's name (`vettingModel`). When the model file changes, the next
    run scores every star again. A model file that no longer loads (for example after a
    CSharpNumerics change) stops the run: train it again with the *Transit vetting model*
    workflow and replace `data/transit/model/`.

For display, the stored result is reduced to these series:

| Series | Reduction |
|---|---|
| Light curve | Binned to 30 minutes |
| Periodogram | Reduced to 1,500 points, keeping peaks |
| Folded curve | One per candidate, at that candidate's period |
| Transits (`transits`) | Per candidate, the detrended 10-minute curve within three durations of each transit (at least 0.1 d), at most 20 transits, each with its number from the first and whether it is clean. The app shows them one by one and overlays odd and even transits |

All charts in the app zoom on the x axis: drag across a chart to zoom in, Ctrl + scroll or a
pinch to zoom, Shift + drag (or one finger on a phone, once zoomed) to move, double-click to
show everything. Clicking a transit tick under the light curve zooms to that transit.

Everything can be exported, in the browser from the result already loaded (no extra requests):

- **Export** on a star's page saves the light curve, the periodogram, the candidate table, the
  folded curves and the transit-by-transit cut-outs as CSV, or the whole result as JSON (the same
  as `/api/v2/Transits/{id}`). Each chart's ⤓ menu saves that chart as PNG, SVG or CSV.
- Every CSV starts with `#` comment lines: star and TIC id, sectors, source URL, analysis
  version, vetting model, when the result was made and when it was exported. Times are BTJD
  (BJD − 2457000).
- **Copy ephemeris** on a candidate card puts period, epoch (BTJD and BJD), duration, depth and
  SNR on the clipboard as text.
- The list of all candidates downloads as CSV with the filters and order that are chosen.
- The star's page links to ExoFOP and MAST by TIC id.
- In the Android app a file is written to the app's cache and handed to the share sheet
  (`@capacitor/filesystem`, `@capacitor/share`), since a download link does nothing there.

The analysed stars are also on the star map:

- On the start page, the sidebar's **Transit Lab stars** layer colours every analysed star blue,
  and gold with a pulsing ring when it has an interesting candidate. Clicking a coloured star
  opens its analysis. The layer is in the URL (`/?layer=transit`), and `&focus=<starId>` turns
  the sky to a star: **Show on the map** on a star's page links there.
- `/transit/map` shows the same stars on the sky instead of in the table, with the same
  search and filter, and the rest of the catalogue faint.
- The 3D system view links to the analysis with the star's top unmatched score.

The Transit Lab pages share one header with four tabs: **Stars** (`/transit`), **Map**
(`/transit/map`), **All candidates** (`/transit/candidates`) and **About** (`/transit/about`),
which explains the search, the planet score and its evaluation, and the limitations in plain
words. Every view keeps its state in the URL, so a link shows the same thing:

| Page | Parameter | Meaning |
|---|---|---|
| Stars, Map | `q`, `interesting=1` | Search text, only stars with interesting candidates |
| All candidates | `q`, `status=known\|unmatched\|secondary`, `interesting=1` | Search, which signals, only interesting ones |
| A star | `lc=<from>,<to>`, `pg=<from>,<to>` | Zoom of the light curve (BTJD) and the periodogram (days) |
| A star | `transit=<candidate>.<n>` | Opens transit-by-transit for a candidate at its n-th transit (both from 1) |

**Copy link** on a star's page copies the current view, and the old `/transit?view=map` still
redirects to `/transit/map`.

`index.json` carries each star's right ascension (hours), declination (degrees) and distance
(parsecs). For catalogue stars they come from the catalogue when the index is rebuilt; the map
uses them for stars that are not in the catalogue.

When a change to the analysis or the engine would change the results, bump
`TransitAnalyzer.Version`. The next run then analyses every star again, because a result with
an older version is never reused.

## Target list

[`targets.json`](../data/transit/targets.json) lists the stars by their catalogue name. It is
picked by hand to show the method well. Every star meets these requirements:

| Requirement | Reason |
|---|---|
| A transiting planet in the NASA Exoplanet Archive, with a TIC id | MAST has no data for the star without one |
| TESS magnitude brighter than about 12.5 | Fainter stars are too noisy for small planets |
| At least one planet with a period short enough for two transits in about 80 days | Otherwise the search cannot find it |

The list covers two groups:

- **Hot Jupiters** such as WASP-18, WASP-121, KELT-9 and HD 189733. Their transits are deep and
  found with very high SNR, and some also show a secondary eclipse.
- **Multi-planet and small-planet systems** such as L 98-59, TOI-270, TOI-178, HD 23472,
  LTT 1445 A and AU Mic. They show the limits of the method: small planets often fall below the
  noise, and long periods fall out of range.

Some stars left out on purpose:

- **TRAPPIST-1:** too faint for TESS.
- **K2-18 and TOI-2257:** too faint, with long periods.
- **WASP-103 and GJ 1214:** MAST has no 2-minute SPOC light curves for them.

**To add a star:**

1. Add its catalogue name to `targets.json`.
2. Start the workflow with `only` set to that name, or wait for the next weekly run.

A star with no 2-minute SPOC data fails with a message in the run summary and gets no result.

## Running locally

```sh
dotnet run --project src/ExoplanetHunter.Transit.Cli -c Release -- --only "WASP-18"
```

| Option | Default | Effect |
|---|---|---|
| `--targets` | `data/transit/targets.json` | Target list |
| `--catalog` | `data/catalog.json.gz` | Catalogue |
| `--output` | `data/transit` | Directory for the results |
| `--cache` | `.cache/mast` | MAST download cache (gitignored) |
| `--max-sectors` | `3` | Most sectors per star |
| `--force` | `false` | Analyse even when the result could be reused |
| `--summary` | | Write a Markdown report of the run |
| `--vetter` | `data/transit/model/vetter.bin` | Vetting model; without the file, candidates are not scored |

## Limitations

- **Only BLS.** The search looks only for box-shaped dips.
- **The planet score is an estimate.** It ranks a real planet above a false positive about 9
  times in 10 among checked TESS candidates, and partly reflects which stars became TOIs. It
  does not make a signal a discovery. Its probabilities are pulled towards the middle (calibration
  is planned). It is weak on instrument effects: signals with only a few transits score too high,
  which is why candidates with fewer than 3 transits are not scored. Hot Jupiters score only
  0.5–0.75 because large, deep transits resemble eclipsing binaries.
- **Young or active stars.** Starspot rotation of a few days, as on HIP 67522, DS Tuc A and
  AU Mic, survives the detrending and appears as unmatched signals.
- **At most 3 sectors and 3 candidates per star.** Planets beyond the third signal are not
  searched for.
- **Catalogue snapshot.** The job uses the catalogue snapshot in the repository, not the weekly
  refreshed copy in production. A planet added only in production is therefore missing from
  the comparison until `data/catalog.json.gz` is updated.
