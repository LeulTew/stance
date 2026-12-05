import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily('daily-owner-report', { hourUTC: 18, minuteUTC: 0 }, internal.bot.runDailyOwnerReport);
crons.daily('daily-player-stats', { hourUTC: 15, minuteUTC: 0 }, internal.bot.runDailyPlayerDigests);
crons.hourly('bot-menu-refresh-sync', { minuteUTC: 5 }, internal.bot.sendBotMenuAndStatsBroadcast, {});

export default crons;
