# Using the exports in Tableau, Power BI, or Excel

Every table behind the report is in [`data/marts/`](data/marts/) as a tidy CSV: one row per observation, one column per field, no merged headers. They load into Tableau, Power BI, or Excel as they are.

This page is a recipe. It does not come with a finished workbook.

## Which file for which question

| You want to | Use | Grain |
|---|---|---|
| Rebuild the pacing chart and breakdown table | `mart_pacing.csv` | Stage, breakdown, value, class, week |
| Explore applicants any way you like | `fact_application.csv` | One row per application, with every milestone date |
| Chart the projections | `mart_projection.csv`, `mart_projection_model.csv` | Class, baseline, week |
| Show the back-test | `mart_backtest.csv` | Class, week, method |
| Look up a report week's dates | `dim_week.csv` | Class and week |

## The pacing chart in Tableau Public

1. Connect to `mart_pacing.csv` as a text file.
2. Set `cycle` and `week_index` to dimensions. Set `as_of_date` to a date.
3. Drag `week_index` to Columns and `SUM(n_to_date)` to Rows. Put `cycle` on Color. Choose a line chart.
4. Add filters for `stage`, `dim`, and `dim_value`, and show them. Set `dim` to `overall` to start.
5. Create a parameter named **Report week** (integer, 0 to 58, default 36).
6. Create a calculated field **Known on the report date**:
   `[cycle] < 2025 OR [week_index] <= [Report week]`
   Put it on Filters and keep True. The newest class now stops at the report date, and the earlier classes show in full.
7. Add a reference line on `week_index` at the **Report week** parameter.

## The comparison table

`mart_pacing.csv` already carries the same week in the two earlier classes, so no table calculation is needed.

1. Filter to `cycle = 2025` and `week_index = [Report week]`.
2. Put `dim_value` on Rows. Add `SUM(n_to_date)` and `SUM(n_one_year_before)`.
3. Create **Change**: `SUM([n_to_date]) - SUM([n_one_year_before])`
4. Create **Percent change**: `[Change] / SUM([n_one_year_before])`

## Things to keep straight

- **Do not sum across breakdowns.** Each `dim` already adds up to the total. Filter to one `dim` at a time, or you will count every student six times.
- **Do not sum `n_to_date` across weeks.** It is a running total. Use `n_new` for activity in a single week.
- **Net deposits can fall.** `n_new` is negative in a week when cancellations outnumber deposits.
- **Label it.** Anything published from these files should say the records are synthetic.
