import { execFileSync } from 'node:child_process';
import { runDoctorChecks } from './doctor.ts';
import { parseArgs } from './firebase-admin.ts';
import {
  isValidProjectId,
  readFirebasercDefaultProject,
} from './project-config.ts';

function printHelp() {
  console.log(`Usage: pnpm app:deploy [options]

Validate production config, build the PWA bundle, and deploy Firestore rules,
indexes, and Firebase Hosting.

Options:
  --project <id>      Override Firebase project ID (defaults to .firebaserc)
  --only <targets>    Firebase deploy targets (default: firestore:rules,firestore:indexes,hosting)
  --skip-build        Skip \`pnpm build\` (use existing dist/)
  --dry-run           Run pre-flight checks and build without deploying
  --help              Show this message`);
}

function runCommand(cmd: string, cmdArgs: string[]): void {
  execFileSync(cmd, cmdArgs, { stdio: 'inherit' });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const checks = runDoctorChecks({ mode: 'prod', checkAuth: false });
  const failed = checks.filter((c) => c.status === 'FAIL');
  for (const check of checks) {
    console.log(`[${check.status}] ${check.name}: ${check.detail}`);
  }
  if (failed.length > 0) {
    throw new Error(
      `Pre-flight checks failed (${failed.length}). Fix the items above before deploying.`
    );
  }

  const projectId =
    typeof args.project === 'string' && args.project.trim()
      ? args.project.trim()
      : readFirebasercDefaultProject();

  if (!projectId || !isValidProjectId(projectId)) {
    throw new Error(
      'Missing valid Firebase project ID. Run `pnpm app:setup --project <id> --email <email>` first.'
    );
  }

  const only =
    typeof args.only === 'string' && args.only.trim()
      ? args.only.trim()
      : 'firestore:rules,firestore:indexes,hosting';

  if (!args['skip-build']) {
    console.log('\nBuilding production PWA bundle...');
    runCommand('pnpm', ['build']);
  }

  if (args['dry-run']) {
    console.log(
      `\nDry run complete. Would deploy (${only}) to Firebase project "${projectId}".`
    );
    return;
  }

  console.log(`\nDeploying (${only}) to Firebase project "${projectId}"...`);
  runCommand('firebase', [
    'deploy',
    '--only',
    only,
    '--project',
    projectId,
    '--non-interactive',
  ]);

  console.log('\nDeployment complete.');
  console.log(`  App URL (iPhone PWA): https://${projectId}.firebaseapp.com`);
  console.log(`  Mirror URL:           https://${projectId}.web.app`);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
