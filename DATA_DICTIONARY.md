# Data dictionary

Standard definitions for the report, the tables behind it, and the flaws planted in the raw exports. All records are synthetic, and the college is invented.

## Definitions the report uses

These are the definitions to agree on before anyone compares two numbers.

| Term | Definition | Why it is defined this way |
|---|---|---|
| **Entering class (cycle)** | The fall a student would enter. The fall 2025 cycle runs from August 1, 2024 to census in September 2025. | Every count belongs to one class. |
| **Report date** | A Monday. The report counts everything through Sunday night. | A Monday-morning meeting sees a finished week. |
| **Same date last year** | The same month and day one year earlier. | Deadlines fall on fixed dates (November 15, January 15, May 1), so matching the calendar date keeps them lined up. Matching the weekday instead would move every deadline by a day. |
| **Inquiry** | A person who entered the system some way other than an application: a search list, a form, a visit, a fair. | A student whose first contact is the application is a stealth applicant, not an inquiry. |
| **Stealth applicant** | An applicant with no inquiry record before the application. | Shows how much of the pool recruiting never saw coming. |
| **Campus visit** | A visit the person attended. | A registration that ended in a no-show or a cancellation is not a visit. |
| **Round applied** | The round on the student's application: Early Decision I, Early Decision II, or Regular Decision. | The round breakdown on the report uses this at every stage, so a student deferred from Early Decision I and admitted in March appears under Early Decision I. Early Decision offers as a college reports them use the admit round, below. |
| **Application** | A submitted application, one per person per class. Dated by the Eastern date it was sent. | A started file is not an application. A student who submits through two platforms is one applicant. |
| **Completed file** | An application with every required document received. | Readers can only act on complete files. |
| **Reportable application** | A completed file whose applicant was notified of admission, non-admission, or a waitlist place, or whose application was withdrawn by the applicant or the college. | This follows the federal admissions survey's definition of an applicant, which the Common Data Set shares. A file that never became complete is not counted, so the figure is lower than submitted applications. The model reconciles to the college's reported totals on this definition. |
| **Offer of admission** | An applicant whose offer has been released. Counted once, on the release date, and never removed. | An offer entered and replaced before release was never seen by the student. A student who later declines was still admitted. |
| **Admit round** | Early Decision if the offer came in the Early Decision round. A student deferred from Early Decision and admitted in March is a Regular Decision admit. A student admitted from the waitlist is a Waitlist admit. | Matches how colleges report Early Decision offers. |
| **Deposit** | The first enrollment deposit payment for a student. | A payment submitted twice is one deposit. |
| **Net deposits** | Deposits paid, less students who have since cancelled. | This is the number that becomes the class. It can go down. |
| **Enrolled** | Deposited and not cancelled at census. | Matches the enrolled count a college reports. |
| **Melt** | Students who deposit and cancel before census. | The gap between May deposits and the September class. |
| **Undecided admit** | Admitted, with no deposit, no decline, and an offer that has not lapsed. Unanswered offers lapse two weeks after the deposit deadline. | The group the yield model is about. |
| **Waitlist** | Offered a place on the waitlist. A student accepts or declines the place; the college later admits some who accepted. | The projection's waitlist state holds everyone offered a place who has not declined. |

## The raw exports

Seven files, shaped like exports from an admissions CRM, an aid system, and an athletics recruiting system. The first 25 rows of each are in [`data/sample/`](data/sample/); `make data` rebuilds them in full.

| File | One row per | Key columns |
|---|---|---|
| `person.csv` | Person record | `person_id`, `entry_term`, `email`, `created_date`, `first_source`, `state`, `country`, `tags` |
| `application.csv` | Application file, submitted or not | `application_id`, `person_id`, `round`, `platform`, `submitted_utc`, `completed_date`, `first_gen`, `aid_intent`, `reader_rating` |
| `decision.csv` | Decision entered on a file | `application_id`, `decision_code`, `confirmed_date`, `released_date` |
| `deposit.csv` | Payment | `application_id`, `paid_date`, `amount` |
| `interaction.csv` | Event registration | `person_id`, `type`, `event_date`, `status` |
| `aid_award.csv` | Aid applicant (from the aid system) | `slate_application_ref`, `need_band`, `pell_eligible`, `offer_date` |
| `athletics_recruit.csv` | Recruit (from the athletics system) | `email`, `sport`, `entry_year` |

Decision codes: `ADMIT`, `DENY`, `DEFER`, `WAITLIST` (the college's decisions); `WL_ACCEPT` (the student accepted a waitlist place); `WITHDRAW` (withdrawn by the student, or closed by the office as incomplete; the reason says which); `DECLINE`, `NORESPONSE`, `CANCEL` (the student's reply to an offer, the lack of one, or a cancellation after deposit).

## Known flaws, and the rule that handles each

The generator plants these on purpose. Each is something real exports do.

| Flaw in the export | What goes wrong if it is ignored | Cleaning rule ([`sql/01_staging.sql`](sql/01_staging.sql)) |
|---|---|---|
| Staff test records, some with offers and deposits | Phantom applicants and deposits | 1. Drop anyone tagged as a test record |
| Two person records for one student, with the email differing only in capitals or a stray space | Inquiries are overcounted, and the student looks like a stealth applicant | 2. One person per email address; the earliest record is the master |
| State typed several ways: `TX`, `tx`, `Texas`, `TX ` | Students fall out of their territory | 3. Standardise through the territory lookup |
| Submit time in UTC | A file sent on deadline night lands on the next day, past the deadline and in the wrong week | 4. Convert to Eastern time before taking the date |
| A student submits through two platforms. About half of these second files were processed alongside the first: marked complete, with the decision released on both | Two applications and two decisions for one applicant | 5. Combine a person's files into one application |
| Decisions entered and replaced before release | Offers counted that no student ever saw | 6. Only released decisions count |
| A payment submitted twice | Two deposits for one student | A deposit is counted once per student |
| The aid system writes the application reference its own way (`a2012345`, `A2012345 `) | Aid records fail to match | Trim and upper-case the reference before joining |
| The athletics system knows a recruit only by email | No shared key | Match on the cleaned email address |
| Registrations that ended in a no-show | Visits overcounted | Only attended events count |

[`pipeline/checks.py`](pipeline/checks.py) reports how many rows each rule touched. It also shows which rules the reported totals depend on: leaving out rule 1, 2, 5, or 6, or the deposit rule, breaks the match. Rules 3 and 4 cannot move a class total; they are tested by recounting people per territory and point-in-time counts in plain Python.

## The model

| Table | One row per | Built in |
|---|---|---|
| `stg_person`, `stg_person_xwalk` | Real person; every record mapped to its master | `01_staging.sql` |
| `stg_application_file`, `stg_file_xwalk`, `stg_application` | Submitted file; file mapped to its application; one application per person | `01_staging.sql` |
| `stg_decision` | Released decision, with the date the next one replaced it | `01_staging.sql` |
| `dim_cycle` | Class, with its census date and whether it is finished | `02_core.sql` |
| `fact_application` | Application, with every milestone date side by side | `02_core.sql` |
| `fact_inquiry`, `fact_visit` | Inquiry; attended campus visit | `02_core.sql` |
| `dim_week` | Class and report week | `02_core.sql` |
| `fact_event` | Milestone reached (a cancelled deposit is a second row counted as -1) | `03_pacing.sql` |
| `fact_app_week` | Application and report week, with its state that week | `04_projection.sql` |
| `fact_open_admit_week` | Undecided admit and week, with what was known that day | `04_projection.sql` |

## The marts

All are in [`data/marts/`](data/marts/) as CSV.

| Mart | One row per | Main columns |
|---|---|---|
| `mart_pacing` | Stage, breakdown, value, class, and week | `n_new`, `n_to_date`, `n_one_year_before`, `n_two_years_before` |
| `mart_cycle_totals` | Class and measure | `model_value`, `reported_value`, `difference`, `source` |
| `mart_cleaning` | Class and cleaning step | `label`, `n` |
| `mart_projection` | Class, baseline class, and week | counts in each state, `projected_pipeline`, `projected_ratio`, `actual_enrolled` |
| `mart_projection_detail` | The same, by state and segment | `n`, `rate`, `rate_source`, `expected` |
| `mart_projection_model` | Class, reply-window week, and the classes the model learned from | `model_open`, `sd_chance`, `sd_fit`, `projected_model`, `projected_low`, `projected_high`, `unsupported_share`, `warning` |
| `mart_backtest`, `mart_backtest_summary` | Class, week, method, and basis (the class or classes learned from); class, phase, method, and basis | `projected`, `actual`, `error`; `mean_abs_error` |
| `mart_calibration` | Class, week, method, and student group | `n_open`, `expected`, `actual`, `gap_points`, `z`, `flag` |
| `mart_model_coefficients` | Class, week, and feature | `coefficient`, `odds_ratio` (blank when not estimated), `training_students` |
| `mart_open_by_territory` | Class, week, and territory | `n_open`, `expected` |
| `fact_application` | Application | every dimension and milestone date, for self-service analysis |

## Application states

On any report date, every application is in exactly one state.

| State | Meaning |
|---|---|
| `future` | Has not applied yet (known only in hindsight; the projection estimates this group) |
| `review` | Submitted, with no decision yet, or deferred. Files that never become complete are closed by the office after decisions go out |
| `waitlist` | Offered a waitlist place and not yet admitted, denied, or withdrawn |
| `open` | Admitted, no reply yet, offer not lapsed |
| `deposited` | Deposit paid and not cancelled |
| `closed` | Denied, withdrawn, declined, lapsed, or cancelled after deposit |

## Breakdowns

| Breakdown | Values | Known from |
|---|---|---|
| Round applied | Early Decision I, Early Decision II, Regular Decision | The application |
| Residency | In state, Out of state, International | The person record and the home state in [`data/seeds/settings.csv`](data/seeds/settings.csv) |
| Territory | Home state, Great Lakes and Plains, Northeast, Mid-Atlantic, South, West, International | [`data/seeds/territories.csv`](data/seeds/territories.csv); the home state is carved out of its region |
| First generation | First generation, Not first generation | The application |
| Financial aid | Applying for aid, Not applying for aid | The application |

Pell eligibility and need come from the aid system and are not known until the aid offer is made. The pacing report does not break down by them, so that an early report never uses information that arrived later. The bias check does use them, because it looks back at a finished class.
