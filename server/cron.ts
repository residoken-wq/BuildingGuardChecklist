import cron from 'node-cron';
import { purgeOldActivity } from './activity';
import { getDb } from './db';
import { sendOverdueSubmitEmails } from './submitEmail';
import { sendDigestSummary } from './mail';

function getHcmNowParts(): { dateStr: string; timeStr: string; weekdayVi: string; dayOfMonth: number } {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${parts.hour}:${parts.minute}`;
  const dayOfMonth = Number(parts.day);

  const weekdayNum = new Date(`${dateStr}T12:00:00+07:00`).getDay();
  const weekdayMap = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
  return { dateStr, timeStr, weekdayVi: weekdayMap[weekdayNum], dayOfMonth };
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function startScheduledJobs(): void {
  // Activity history is kept 180 days; purge older rows every night.
  cron.schedule(
    '30 3 * * *',
    () => {
      try {
        const removed = purgeOldActivity();
        if (removed > 0) console.log(`[activity] Purged ${removed} entries older than the retention period.`);
      } catch (err) {
        console.error('[activity] Purge failed:', err);
      }
    },
    { timezone: 'Asia/Ho_Chi_Minh' },
  );

  let lastDailyRun = '';
  let lastWeeklyRun = '';
  let lastMonthlyRun = '';

  cron.schedule(
    '* * * * *',
    async () => {
      try {
        const db = getDb();
        const cfg = db.prepare('SELECT * FROM export_config WHERE id = 1').get() as
          | {
              daily_summary_enabled: number;
              daily_summary_time: string;
              weekly_summary_enabled: number;
              weekly_summary_day: string;
              monthly_summary_enabled: number;
            }
          | undefined;
        if (!cfg) return;

        const { dateStr, timeStr, weekdayVi, dayOfMonth } = getHcmNowParts();
        const appUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3001}`).replace(
          /\/+$/,
          '',
        );

        // Report emails whose PDF never arrived from the guard's device: send the summary alone.
        await sendOverdueSubmitEmails(appUrl).catch((err) => console.error('[mail] Overdue report emails failed:', err));

        if (cfg.daily_summary_enabled && timeStr === cfg.daily_summary_time && lastDailyRun !== dateStr) {
          lastDailyRun = dateStr;
          await sendDigestSummary('daily', dateStr, dateStr, `Ngày ${dateStr}`, appUrl);
        }

        if (
          cfg.weekly_summary_enabled &&
          weekdayVi === cfg.weekly_summary_day &&
          timeStr === cfg.daily_summary_time &&
          lastWeeklyRun !== dateStr
        ) {
          lastWeeklyRun = dateStr;
          const fromDate = shiftDate(dateStr, -6);
          await sendDigestSummary('weekly', fromDate, dateStr, `Tuần (${fromDate} → ${dateStr})`, appUrl);
        }

        if (cfg.monthly_summary_enabled && dayOfMonth === 1 && timeStr === '08:00' && lastMonthlyRun !== dateStr) {
          lastMonthlyRun = dateStr;
          const prevEnd = shiftDate(dateStr, -1);
          const prevStart = `${prevEnd.slice(0, 7)}-01`;
          await sendDigestSummary('monthly', prevStart, prevEnd, `Tháng ${prevStart.slice(0, 7)}`, appUrl);
        }
      } catch (err) {
        console.error('[cron] Scheduled job error:', err);
      }
    },
    { timezone: 'Asia/Ho_Chi_Minh' },
  );
}
