import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily('daily-owner-report', { hourUTC: 18, minuteUTC: 0 }, internal.bot.runDailyOwnerReport);
crons.weekly('weekly-player-stats', { dayOfWeek: 'sunday', hourUTC: 15, minuteUTC: 0 }, internal.bot.runWeeklyDigests);

export default crons;
