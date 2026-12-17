# Fastest Bulk IBAN Checksum Validator in Node

Entry for the make.fun bounty "Fastest Bulk IBAN Checksum Validator in Node".

`main.ts` is a single-file, zero-dependency Node.js 22 program. Graded mode
reads the single test file from `/input/<id>.in` and writes one answer line
per input line to `/output/<id>.out`. Without an `/input` file it reads stdin
and writes stdout (local sample check).

Validation: strip spaces, uppercase; an IBAN is valid iff length is 15..34,
matches `/^[A-Z]{2}\d{2}[A-Z0-9]+$/`, and moving the first 4 chars to the end
and replacing A-Z with 10..35 gives an integer congruent to 1 mod 97.
Answers are `<CC> VALID` / `<CC> INVALID` (`XX INVALID` when fewer than 2
leading ASCII letters).
