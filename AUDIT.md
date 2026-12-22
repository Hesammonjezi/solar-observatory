# Solar Observatory audit

## Findings and changes

| Severity | Finding | Correction |
|---|---|---|
| Critical | Invalid calendar dates and nondecimal numbers could pass | Strict calendar, offset and numeric validation |
| High | Interval-average measurements were integrated as instantaneous | Explicit measurement modes and duration |
| High | Median-based gaps could bridge missing data | Configurable expected interval, barriers, overlap checks and coverage |
| High | Missing results could appear as zero | Unavailable values for insufficient energy, uncertainty and PR |
| High | Conflicting duplicates were silently discarded | Exclude all conflicting measurements at a timestamp |
| High | Uncertainty ignored shared endpoints and correlation | Weighted covariance model with explicit correlation |
| High | Rapid file selections could show stale data | Terminate old workers and ignore stale messages |
| High | Large files blocked the interface | Worker processing, cancellation and size/row limits |
| Medium | Untrusted names could enter output markup | Text-only DOM insertion and generated report nodes |
| Medium | Spreadsheet formulas could be exported | Escape formula-leading text and export normalized values |
| Medium | No CSP or response hardening | Static CSP and local server security headers |
| Medium | Temperature comparison ignored irradiance | Separate temperature/POA bands with counts |
| Medium | Chart decimation lost peaks and bridged gaps | Bucket extrema and conservative breaks |
| Medium | No range, timezone or exact point inspection | Zoned range controls, zoom and worker point queries |
| Medium | Deployment did not depend on tests | Test-gated deployment with pinned action revisions |
| Low | Top bar and mobile charts lacked consistent styling | Responsive panels, scrollable charts and focus indicators |

## Assessment

Scores are engineering judgments on a 0–100 scale, not independent certification
or measured benchmark results. Before scores describe the previous source.
After scores account for automated coverage and the limitations below.

| Area | Before | After |
|---|---:|---:|
| Scientific correctness | 38 | 85 |
| CSV validation | 35 | 88 |
| Security | 50 | 83 |
| Reliability | 40 | 85 |
| Performance | 48 | 82 |
| UI and accessibility | 52 | 78 |
| Tests | 25 | 82 |
| Deployment | 55 | 85 |

## Remaining limitations

- Browser-level visual, mobile, screen-reader, PNG encoding and actual download
  behavior require manual testing. UI state and export dispatch are tested
  with doubles, not a real browser.
- Gap thresholds and bounds require site-specific configuration. The project
  cannot infer missing leading or trailing periods from the file alone.
- The uncertainty model uses a common nonnegative correlation. Sensor
  calibration, irradiance uncertainty and systematic effects need additional
  measurement models.
- Temperature bands do not control for all confounders. PR requires consistent
  AC power, rated DC power and representative plane-of-array measurements.
- Files are read into memory inside the worker. Very large files may exceed
  available device memory even below the configured limit.
- Static hosting cannot set all HTTP security headers. CSP meta does not
  provide frame-ancestors protection. Use a host with configurable headers
  when that protection is required.
- Actions are pinned to resolved commits. Upstream actions may reference
  their own dependencies. Review and update pins periodically. GitHub
  deployment has not been run against a live repository.

## Feature priorities

| Priority | Feature | Value / complexity | Data needed |
|---|---|---|---|
| 1 | Daily and monthly comparison | High / low | Timestamp and power |
| 2 | Production anomaly detection | High / medium | Historical baseline and preferably irradiance |
| 3 | Actual versus expected production | High / medium | Expected series or calibrated model |
| 4 | Performance degradation | High / high | Long history, weather and plant changes |
| 5 | Inverter downtime | High / medium | Per-inverter status and timestamps |
| 6 | Lost energy | High / high | Expected production and outage attribution |
| 7 | Weather-based forecasting | Medium / high | Weather forecasts and training history |
| 8 | Economic report | Medium / medium | Tariffs, currency and cost assumptions |

Features in this table are planned and require the indicated data.
