import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { loadEnv } from './config/env.js';
import { buildApp } from './app.js';

async function main() {
  const env = loadEnv();
  const prisma = new PrismaClient();
  await prisma.$connect();

  const app = await buildApp({
    prisma,
    env,
    uploadsDir: path.resolve(process.cwd(), 'uploads')
  });

  await app.listen({ port: env.PORT, host: env.HOST });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
