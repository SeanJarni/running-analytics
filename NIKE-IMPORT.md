# Getting runs in from Nike Run Club (and anything else)

Nike Run Club has no "Export GPX" button. You don't need one. Any run you can
**see on a screen** can become a run in RUNLOG, using an AI chat you already
have. Anyone can follow these same steps and get the exact same format.

## What you trade off

A screenshot shows the *summary* of a run — distance, time, pace, maybe heart
rate and elevation. It does **not** contain the second-by-second GPS track.
So screenshot-sourced runs:

- ✅ count toward **shoe mileage**, **weekly load**, and the **acute:chronic
  ratio**
- ❌ have **no pace ribbon, splits, or best efforts** (those need a GPS track)

If you want the full ribbon on a run, export it as GPX instead (e.g. via the
free **RunGap** app on iPhone) and drop that in. For everything else — old
history, treadmill runs, days you forgot your watch — screenshots are perfect.

## The steps

1. In Nike Run Club, open a run — or the **list** of runs (one screenshot of
   the list can hold many runs at once).
2. Take a screenshot.
3. Open any AI chat: **ChatGPT, Gemini, or Claude**.
4. Paste the instructions below, then attach your screenshot(s).
5. The AI replies with a CSV. Save it as a file ending in **`.csv`**.
6. In RUNLOG → **Import**, drop the `.csv` file on the import area (or the
   **Copy AI instructions** button there gives you this same prompt).
7. If it mentions a shoe, assign it in the prompt that pops up after import.

Do a screen or two at a time and glance at the numbers against your
screenshot — AIs occasionally misread small text. Anything the AI wasn't sure
about is flagged with `CHECK:` in that run's notes.

## The instructions to paste (copy this exactly)

> You convert screenshots of running activities (Nike Run Club, Strava,
> treadmill consoles, etc.) into CSV for a running-log app called RUNLOG.
>
> Output ONLY a CSV code block — no prose before or after it. The first line
> must be EXACTLY:
>
> `date,start_time,distance,units,duration,type,avg_hr,elev_gain_m,shoe,notes`
>
> Then one row per run. Rules for each column:
> - **date**: YYYY-MM-DD. If a screenshot says "Today"/"Yesterday"/a weekday
>   with no year, ASK me for the date instead of guessing.
> - **start_time**: 24-hour HH:MM if shown, otherwise leave blank.
> - **distance**: the number only (no unit). **units**: "mi" or "km" — read
>   the app's own label, do not assume.
> - **duration**: total elapsed run time as m:ss or h:mm:ss (e.g. 45:30 or
>   1:02:15).
> - **type**: one of easy, long, tempo, intervals, race. If it's not obvious,
>   use easy.
> - **avg_hr**: whole number of beats per minute, blank if not shown.
> - **elev_gain_m**: elevation gain in METERS, blank if not shown. If the app
>   shows feet, convert (feet × 0.3048, rounded).
> - **shoe**: leave blank unless I tell you the shoe name.
> - **notes**: any free text; if the text contains a comma, wrap the whole
>   field in "double quotes".
> - If any value is unreadable or you had to guess it, write "CHECK: <what>"
>   in the notes column so I can verify. Never silently invent a number.
>
> A single screenshot may show a LIST of several runs — output every run you
> can see, one row each.

## Why the format is locked

The column list above is the exact header RUNLOG's importer reads, and the
in-app **Copy AI instructions** button is generated from that same list — so
the prompt here, the prompt in the app, and the parser can never drift apart.
That's what lets you and anyone you share this with produce identical files.
