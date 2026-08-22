import "dotenv/config";
import cron from "node-cron";
import { runDailyDigest } from "./dailyPipeline.js";

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  let once = false;
  let topic: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--once") once = true;
    else if (args[i] === "--topic") topic = args[++i];
  }

  return { once, topic: topic ?? process.env.NEWS_TOPIC };
}

const { once, topic } = parseArgs(process.argv);

if (once) {
  runDailyDigest(topic).catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  const schedule = process.env.CRON_SCHEDULE ?? "0 8 * * *";
  console.log(
    `Media-bot starting. Schedule: "${schedule}" (cron, daily digest, topic: "${topic ?? "AI"}"). Ctrl+C to stop.`
  );

  cron.schedule(schedule, () => {
    runDailyDigest(topic).catch((err) => console.error("Scheduled run failed:", err));
  });
}
