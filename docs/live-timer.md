# Live scores timer

GitHub's own scheduler often starts the live-scores job hours late or skips it, which is why game days
needed a hand start. The fix is a free outside timer (cron-job.org) that asks GitHub to start the
"Live scores" workflow every 15 minutes during game windows. Each start does one pull, checks the site
and publishes. Starts when no games are on change nothing and make no commit.

It takes two things only you can make: a GitHub token that can start workflows in this one repo, and a
cron-job.org account. About 10 minutes.

## 1. Make the GitHub token

1. On GitHub, open your profile picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens** > **Generate new token**.
2. Name: `BVFFB live timer`. Expiration: the longest it offers (put a reminder on your calendar for the day before).
3. Repository access: **Only select repositories** > **BVFFB**.
4. Permissions > Repository permissions > **Actions**: **Read and write**. Leave everything else as is.
5. **Generate token** and copy it. You'll paste it into cron-job.org in step 2, and nowhere else.

## 2. Set up the timer on cron-job.org

1. Sign up at https://cron-job.org (free) and confirm your email.
2. **Create cronjob**.
3. Title: `BVFFB live scores`
4. URL: `https://api.github.com/repos/carthur010/BVFFB/actions/workflows/live.yml/dispatches`
5. Execution schedule: **Custom**, time zone **America/New_York**
   - Days of week: Sunday, Monday, Tuesday, Thursday, Friday, Saturday
   - Hours: 0, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23
   - Minutes: 4, 19, 34, 49
   - (Every day of the month, every month.) This covers Sunday afternoons and nights, Monday,
     Thursday and Saturday games, and the hour after midnight when night games run late.
6. **Advanced** tab:
   - Request method: **POST**
   - Headers (add three):
     - `Accept` = `application/vnd.github+json`
     - `Authorization` = `Bearer ` followed by the token from step 1
     - `Content-Type` = `application/json`
   - Request body: `{"ref":"main"}`
7. Notifications: turn on "notify on failure", so an expired token emails you.
8. Save, then use **Test run**. A success shows status 204 (or 200). Within a minute, a new
   "Live scores" run should show under the repo's **Actions** tab with the event "workflow_dispatch".

## Optional: the nightly data refresh too

The "Refresh league data from ESPN" job has the same late-start problem. To pin it down, create a
second cronjob the same way with:

- Title: `BVFFB nightly refresh`
- URL: `https://api.github.com/repos/carthur010/BVFFB/actions/workflows/update-data.yml/dispatches`
- Schedule: every day at 6:17 (America/New_York)
- Same token, headers and body.

## Good to know

- GitHub's own schedules stay on as a backup. If both fire close together, GitHub runs them one after
  the other, and a run with nothing new makes no commit.
- When the token expires, the timer fails and cron-job.org emails you. Make a new token the same way
  and paste it into the Authorization header of each cronjob.
- To pause live updates in the offseason, switch the cronjob off in cron-job.org.
