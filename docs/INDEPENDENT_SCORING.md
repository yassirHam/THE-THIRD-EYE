# Independent scoring rehearsal

This implementation rehearses the [draft protocol](UNSEEN_EVALUATION_PROTOCOL.md)
with synthetic records. It does not establish non-exposure, registration,
real data availability or independent performance. No candidate or
sealed archive belongs in this workflow.

## Minimum reproducible check

Run `python -m pytest -q tests/test_independent_scoring.py tests/test_eligibility_audit.py`
from the repository root. The tests create invented daily rows in memory.
The separate parity test replays all 72 previously published eligible open
region-months. It compares each of four rates and baseline-relative effects,
the residual error scale at six decimal places and the issued direction
or abstention. No fitted parameter is updated.

[independent_baselines.json](../benchmark/independent_baselines.json) contains
only 24 region and calendar-month records. Each D and O pair is the pooled
2016–2018 Aqua baseline repeated in the public open cases. The seasonal
factor comes from the corresponding `seasonal_ratio_factors_by_region`
entry. The parity test checks these values against the
[published bundle](../frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json).
The prediction stage reads only the extracted parameters, residual model
and factor registry. It preserves the model's eight-decimal base factor
and the registry's separate full-precision single factor.

## Stages and stop conditions

1. Review `manifest()` and retain its `manifest_sha256()` independently.
   The manifest includes model, factor, baseline, scoring code, eligibility
   code, predictor, metric and protocol text hashes. The three parameter
   files also have pinned portable digests. A mismatch stops the run.
2. The synthetic custodian takes the expected manifest digest and snapshots
   the inventory. The [eligibility guard](ELIGIBILITY_AUDIT.md) checks
   the full grid. A failed floor leaves only `feasibility` available.
3. Pass only `packet` bytes and their trusted digest to `lock_predictions`.
   The packet contains eligibility flags for all 20 cases, the freeze
   digest and eligible VIIRS totals. The predictor uses each sensor's own
   support, the full calendar capacity for VIIRS usability, and the
   frozen phase and decision rule. It rejects missing or nonfinite
   predictions. Retain the exact canonical JSON lock bytes and record
   their SHA-256 independently before scoring.
4. Call the custodian's `score` once with the lock and expected digest.
   The custodian checks the UTC timestamp, packet, freeze, complete
   recomputed predictions and inventory integrity before aggregating
   target Aqua or joining references. A failed score attempt consumes
   the run. The return value includes the full ledger, lock, digests,
   timestamps, paired losses and reference rates.

The primary difference is the mean residual absolute error minus the
single-factor absolute error, counting every eligible month including
abstentions. Relative reduction is a fraction, undefined at zero
single-factor MAE. Directional ratios retain numerators, denominators and
null values when undefined. The five sensitivity checks drop each
two-month calendar block across both regions together. A negative
difference describes lower observed error on this sample only.

## Portable source identities

For repository text files only, replace CRLF with LF before hashing
the bytes with SHA-256. Keep all other whitespace unchanged. The draft
protocol's local file-byte hashes describe one Windows checkout. Portable
identities used by the rehearsal survive Git checkout line-ending changes.

| Parameter file | Portable SHA-256 |
| --- | --- |
| residual_model.json | `01c6a3d57493923dc9dfb36be3b0721c28756543cc7aaa0aecc41e90dfc6f095` |
| factor_registry.json | `09bc8fe3ca260433c2610326bbc0e7884fb22087160c1e9898eacea308ca8926` |
| independent_baselines.json | `bbb94989eff7724bd2cab2df630432104331106cf246f9307f4e49ba9632e95a` |

Always hash inventory snapshots, packets and prediction locks as their
exact serialized bytes. Do not normalize their line endings or whitespace.

## Limits

The rehearsal uses one Python process, synthetic identities and a local
clock. Object boundaries and hashes detect inconsistent inputs but cannot
prevent privileged access, authenticate signatures, enforce one attempt
across restarts or establish external timestamps. A real campaign still
requires independently approved registration, a complete signed execution
environment, separate custody, immutable logs and the original protocol's
access controls. No production ingest path is provided.
