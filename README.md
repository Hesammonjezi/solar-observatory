# Solar Observatory

## About

I built Solar Observatory to make solar plant data easier to explore. It turns
CSV measurements into clear power and energy charts, data quality checks, and
useful comparisons across temperature and irradiance conditions.

I wanted the analysis to stay transparent and practical. Solar Observatory
offers both instantaneous-power and interval-average methods, accounts for
measurement uncertainty when the required data is available, and keeps CSV
processing in the browser.

**Built by hesam**

## What it can do

- Analyze solar plant CSV data locally in the browser.
- Plot power and accumulated energy, with zoom and point inspection.
- Check missing, invalid, duplicate, and conflicting measurements.
- Compare power across temperature and irradiance bands.
- Calculate energy uncertainty and Performance Ratio when the required inputs
  are present.
- Export analyzed CSV files, PNG charts, and HTML reports.

## Run

From this directory, run `python app.py` or `python3 app.py`.
Open http://localhost:8000. Use `--port 8001` if needed. No Python packages
are required. Use the local server rather than opening the HTML file directly
because browsers restrict workers on file URLs.

Choose a CSV, set the measurement type and expected interval, then select
**Apply settings** to reanalyze. Click the power chart to inspect a sample and
center the next zoom. The file is read in a browser worker and is not sent to
the server. Cancel stops the worker. The included `examples/test.csv` is
synthetic and deliberately contains missing and duplicate records.

## Input

UTF-8 comma-separated CSV with a header. BOM, CRLF, quoted fields and quoted
newlines are supported. Required columns are `timestamp` and `power_kw`.
Optional columns are `temperature_c`, `power_uncertainty_kw` and
`poa_w_m2` (plane-of-array irradiance). Uncertainty is a standard deviation
in kW, one sigma. Empty optional values are unavailable. Other columns are ignored.

Timestamps use YYYY-MM-DDTHH:mm[:ss[.sss]] with Z or ±HH:mm. A space may
replace T. A missing offset means UTC and is counted in the quality panel.
The offset -00:00 is rejected. Filter dates are interpreted in the selected
zone. Ambiguous and nonexistent local times are rejected. The start is
inclusive and the end exclusive. Filtering selects timestamps, including
interval starts, without clipping intervals at the filter boundary.

Power must be 0–10⁹ kW, temperature −100–150°C, uncertainty 0–10⁹ kW,
and POA irradiance 0–2000 W/m². These are validation bounds, not equipment
ratings. Decimal and scientific notation are accepted. Invalid required
measurements are excluded. Timestamped invalid rows interrupt integration.
Identical duplicates are collapsed. Conflicting measurements at the same
timestamp are all excluded. An invalid optional value becomes unavailable
and is counted. Rows with an invalid timestamp cannot be placed on the timeline.

## Calculations

Instantaneous mode uses trapezoids between adjacent valid samples.
An interval longer than 1.5 times the configured expected spacing is excluded.
Interval-average mode treats each timestamp as the start of a fixed-duration
interval and uses power × duration. Overlapping intervals are excluded on both
sides. The final interval is included in this mode.

Energy E = Σ wᵢ Pᵢ, with weights in hours. For a trapezoid each endpoint gets
half the elapsed hours. Sample mean = ΣPᵢ/n. Time-weighted mean = E/valid hours.
Coverage = valid hours / observed span. In interval mode the span includes the
last interval. Excluded hours = span − valid hours. Coverage does not estimate
missing time outside the observed span. Sparse samples make gap estimates
unreliable. No valid integration intervals means energy is unavailable.

For energy uncertainty the assumed covariance is Cov(Pᵢ,Pⱼ) = ρ σᵢ σⱼ
for distinct samples, with 0 ≤ ρ ≤ 1 and variance σᵢ² on the diagonal.
Thus σE² = (1−ρ) Σ(wᵢσᵢ)² + ρ(Σwᵢσᵢ)².
Shared trapezoid endpoints use their combined weights. Any missing contributing
σ makes energy uncertainty unavailable. This model does not cover arbitrary
correlation matrices or systematic biases outside the supplied model.

PR = E / [Pdc,rated × Hpoa / Gref], where Hpoa is integrated POA in kWh/m²
and Gref = 1 kW/m². PR requires a positive rated DC power in kWp and complete
POA on the contributing intervals. No PR is reported when irradiation is zero.
Temperature comparisons group samples into 5°C and 100 W/m² POA bands.
The unknown-POA group is separate. This is descriptive stratification and does
not isolate a causal temperature effect.

## Limits and outputs

Defaults are 20 MiB and 200,000 data rows. The UI permits up to 50 MiB and
500,000 rows. Calculations use all accepted rows. Chart reduction retains
bucket extrema and breaks lines in buckets containing gaps. Zoom requests
fresh points from the worker. A click retrieves the nearest original sample.
CSV and report cover the selected time range. PNG and report charts reflect
the current zoom. The HTML report contains generated text and SVG only.

## Tests

Node.js 22 is sufficient. No package installation is needed.

```bash
node --test tests/*.test.js
python3 -B -m unittest discover -s tests -p 'test_*.py'
```

The UI tests use DOM and worker doubles. Real browser rendering, downloads and
assistive technology still require manual verification. See [AUDIT.md](AUDIT.md)
for findings, limitations and feature priorities.

## GitHub Pages

Upload this folder's contents to a repository. In Settings → Pages select
GitHub Actions. The workflow tests pull requests and pushes to main. Deployment
requires the test job to pass and runs only on main. The published artifact
contains only `web/`. No paid server is required for this static site.
The CSP is provided by a meta tag on Pages. GitHub Pages does not let this
project set all response headers. Do not commit private measurements.
