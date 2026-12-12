# H2.2-B2 UID revision procedure

The initial v3 allocation keeps all v2 subscription UIDs. The exact-path
regional allocator uses distinct dates per country/year, exact path, source,
source rule and occurrence role; legal variants at the same date share a
slot but have distinct event IDs. B1 candidate IDs and evidence are unchanged.
A sibling-only date change no longer renumbers new path-specific identities.
Same-path date insertions/reordering, adoption changes and source corrections
still require reviewed continuity decisions. The PR's provisional regional
IDs are not an approved release baseline: if any were distributed, archive
that snapshot and review the changed IDs before releasing the corrected build.

## Persist approved history

1. Run the independent v2 -> v3 migration gate, for example
   `node dataset/uid-audit.mjs <independent-v2-data> <initial-v3-data> > uid-initial.json`.
   Save `uidHistory` from the approved report as an immutable or versioned
   release artifact, with its `uidHistorySha256`. The identity migration diff
   also includes these fields under `uidContinuity`.
2. For a subsequent approved revision, copy the last approved history digest
   into `previousHistorySha256` in the review configuration and record only
   current-transition `decisions`. The checked-in null pin is intentionally
   unusable until a real baseline has been approved.
3. Run `node dataset/uid-audit.mjs <old-data> <new-data> <review-config.json> <previous-approved-history.json>`.
   Archive the resulting `uidHistory` and `uidHistorySha256` with the approved
   snapshot and config. Do not overwrite or regenerate the previous receipt.
   The receipt binds the live ID/UID allocation set and registry version to
   the previous history digest. Retired IDs and UIDs are cumulative tombstones
   with their original review evidence. Both national and regional allocations
   are checked. A stale or omitted history, a different digest, or any reuse
   of a retired ID or UID fails closed. Keep the approved config and receipts
   in trusted version control/release storage: hashes are integrity bindings,
   not signatures or independent proof of approval.

This is an offline continuity audit, not a correction engine or authorization
of new holiday law. The pinned B1 evidence/build gate remains in force.
