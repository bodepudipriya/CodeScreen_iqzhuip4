import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding database...");

  const {
    values: { environment },
  } = parseArgs({
    options: {
      environment: { type: "string" },
    },
  });

  const envName = environment === "test" ? "test" : "default";
  console.log(`Using '${envName}' environment`);

  const seedPrefix = envName === "test" ? "hidden.test-" : "";
  const seedFolder = join(__dirname, "seed");

  function importSeedFile<T>(name: string): T {
    const prefixedPath = join(seedFolder, `${seedPrefix}${name}`);
    if (existsSync(prefixedPath)) {
      return require(prefixedPath);
    }

    const fallbackPath = join(seedFolder, name);
    if (existsSync(fallbackPath)) {
      return require(fallbackPath);
    }

    throw new Error(`Seed file not found: ${seedPrefix}${name}`);
  }

  const { shifts } = importSeedFile<{ shifts: any[] }>("shifts.ts");
  const { workers } = importSeedFile<{ workers: any[] }>("workers.ts");
  const { workplaces } = importSeedFile<{ workplaces: any[] }>("workplaces.ts");

  // Use for loop instead of `await Promise.all` for stable insertion order
  for (const data of workers) {
    await prisma.worker.create({ data: data as any });
  }

  for (const data of workplaces) {
    await prisma.workplace.create({ data: data as any });
  }

  for (const data of shifts) {
    await prisma.shift.create({ data: data as any });
  }

  console.log("Seeding complete.");
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
