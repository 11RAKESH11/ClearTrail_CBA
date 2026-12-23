# Payee name check

When a customer adds a payee, ClearTrail compares the name they typed with the name on the account. If the two do not fit, it warns the customer before any money moves. The check only warns. The customer can still save the payee and pay.

## What the customer sees

| Result | When adding the payee | In the payee list | Before paying |
| --- | --- | --- | --- |
| Matches | Saved, with a note that the name matches | No label | Matches |
| Close | Asked to check the spelling | Name nearly matches | Nearly matches |
| Does not match | Warned that it can be a mistake or a scam | Name does not match | A warning, and the button says **Pay anyway** |
| Not checked | Saved, with the reason | No label | Not available at Harbor Bank |

After a warning, the customer chooses **Edit details** or **Save anyway**.

Only Demo Bank accounts can be checked. Harbor Bank is a simulated outside bank, so ClearTrail has no names for its accounts. If the check itself fails, for example because the connection drops, the customer can still go on.

The result is not stored. Saved payees are compared again when they are shown, so payees saved before this feature existed are covered too.

## How names are compared

Capitals, accents, spaces, punctuation and a title in front, such as Mr or Dr, never count.

| Typed | On the account | Result | Why |
| --- | --- | --- | --- |
| ASHA RAO | Asha Rao | Matches | Same letters in the same order |
| Dr Asha Rao | Asha Rao | Matches | Titles do not count |
| Priya Deshmuk | Priya Deshmukh | Close | One typing mistake |
| Laxmi Nair | Lakshmi Nair | Close | Two common spellings of one name |
| A. Rao | Asha Rao | Close | An initial |
| Rao Asha | Asha Rao | Close | The names have moved |
| Asha | Asha Rao | Close | A name is missing |
| Rohan Malhotra | Priya Deshmukh | Does not match | Another person |

Only the same letters in the same order are a match. A name that could belong to the same person, without being certain, is close.

## Privacy

- **The real name is never shown and never leaves the server.** The customer learns only whether the name they typed fits the account.
- **Names cannot be found by trying many.** One customer can do 40 checks and saves in an hour. The count is kept in memory, so it starts again when the API restarts.
- **Every check of an account is in the audit log**, with the account and the result. The typed name is not written to the audit log or the server logs (NFR-15).

## How well it works

Measured on 22 December 2026 with made-up names, 20,000 pairs per line.

| The customer typed | Matches | Close | Does not match |
| --- | ---: | ---: | ---: |
| The right name, with other capitals or a title | 100% | 0% | 0% |
| The right name with one typing mistake | 6% | 94% | 0% |
| The right name with two typing mistakes | 1% | 66% | 33% |
| The surname first, an initial, or only the first name | 0% | 100% | 0% |
| Another person with the same first name | 0% | 0.1% | 99.9% |
| Another person with the same surname | 0% | 0.2% | 99.8% |
| Any other person | 0% | 0% | 100% |

Mistakes that only touch the space between two names still match.

The name lists were written while the check was being built. The figures show how the rules behave, not how real customers type.

## Known limits

- **A match does not mean the payee can be trusted.** A fraudster who gives their own real name and account number passes the check.
- **People with almost the same name are close**, not a mismatch: Rajesh and Rakesh, or Patel and Patil. Among 6,973 pairs of common first names and surnames, 17 are close and none match.
- **Some other spellings look too different** and do not match, such as Goyal and Goel, or Ayesha and Aisha. This happened for 7 of 83 pairs of spellings.
- **Another script does not match.** A name typed in Hindi script does not fit the same name in English letters.

The tests in `packages/core/src/name-check.test.ts` list all 17 close pairs and all 7 missed spellings.

## How real banks do it

CommBank's [NameCheck](https://www.commbank.com.au/support/security/namecheck.html) also compares the details before a first payment, and asks the customer to check again if they do not look right.

In India, the Reserve Bank asked banks to offer a free [name look-up](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12759) for NEFT and RTGS payments by 1 April 2025. That service shows the payer the name of the account holder. ClearTrail shows only whether the name fits, so that customers learn less about each other.

## Where the code is

| Part | File |
| --- | --- |
| Comparing two names | `packages/core/src/name-check.ts` |
| API: `POST` and `GET /api/v1/beneficiaries/name-checks` | `apps/api/src/routes/payee-names.ts` |
| Warnings, labels and texts | `apps/web/src/components/PayeeName.tsx` |
