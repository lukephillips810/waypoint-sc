# Closed host receipt grammar

Parses bounded metadata, checks event/status combinations and binds a receipt to an exact session/project revision scope.

## Run

From this directory, use Node.js 24+ and run `node --test test.mjs`. Uses only built-in crypto.

## Adaptation

receipts.ts. Removed disk ledger imports, flat ledger serialization and persistence/time-window functions. Scope hashing, receipt parsing and metadata binding are retained.

All test inputs are synthetic.

## Scope

Parser only: not an attestation, authentication mechanism, time-window check or persistent deduplication ledger. Fixtures contain invented identifiers only.
