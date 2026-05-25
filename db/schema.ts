// Schema aggregator. drizzle-kit reads this file (per drizzle.config.ts)
// and produces migrations covering every module's tables.
//
// To add a module: re-export its src/modules/<name>/shared/schema.ts here.
// Modules MUST NOT import from this file — they own their own schema and
// reference sibling tables only via their public facade (D14).

export * from '@/modules/iams/shared/schema';
