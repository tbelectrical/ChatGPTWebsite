import {existsSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {join,resolve,dirname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

// Minimum releases for the site's dependency lines, including the December 2026 Hostinger scan.
export const minimumVersions = {
  undici:'7.30.4', ws:'8.23.2', sharp:'0.35.5', esbuild:'0.28.2',
  next:'16.5.2', vite:'8.1.7', '@vitejs/plugin-rsc':'0.5.38',
  'image-size':'2.0.3', satori:'0.33.5', '@vercel/og':'1.0.3', fflate:'0.8.3',
  // GHSA-xqc2-xf4c-x3h3: pin this project's React 19.2 line to the patched release.
  'react-server-dom-webpack':'19.2.9',
};

// The CVE record was corrected on 3 Nov 2026: minimatch 3.x is not affected.
// https://github.com/CVEProject/cvelistV5/blob/main/cves/2026/118xxx/CVE-2026-118764.json
const vulnerableRanges = {
  // The combined affected range extends through 11.0.9. Preserve the legacy 3.x API.
  minimatch: {
    introduced:'7.0.0', fixed:'11.0.10',
    advisory:'CVE-2026-118764, CVE-2026-140008, CVE-2026-140006 or GHSA-3924-r96c-gp9w',
  },
};

function compareVersions(actual, expected) {
  for(let i=0;i<3;i++) if(actual[i]!==expected[i]) return actual[i]-expected[i];
  return 0;
}

export function scanDependencies(root) {
  const names=new Set([...Object.keys(minimumVersions),...Object.keys(vulnerableRanges)]);
  const installed = new Map([...names].map(name=>[name,new Set()]));
  const visited = new Set();
  const visitedModules = new Set();
  function packageDirectory(directory) {
    let real;
    try { real=realpathSync(directory); } catch { return; }
    if(visited.has(real)) return;
    visited.add(real);
    const manifest=join(real,'package.json');
    let pkg;
    if(existsSync(manifest)) {
      pkg=JSON.parse(readFileSync(manifest,'utf8'));
      installed.get(pkg.name)?.add(pkg.version);
    }
    modules(join(real,'node_modules'));
    // pnpm places reachable dependencies beside the package's real directory.
    // Follow these links, never stale, unreachable entries in the virtual store.
    if(pkg && real.includes(`${sep}.pnpm${sep}`)) {
      modules(pkg.name.startsWith('@') ? dirname(dirname(real)) : dirname(real));
    }
  }
  function modules(directory) {
    if(!existsSync(directory)) return;
    const real=realpathSync(directory);
    if(visitedModules.has(real)) return;
    visitedModules.add(real);
    for(const entry of readdirSync(directory,{withFileTypes:true})) {
      const child=join(directory,entry.name);
      if(entry.name==='.pnpm') continue;
      if(entry.name.startsWith('@')) {
        for(const scoped of readdirSync(child)) packageDirectory(join(child,scoped));
      } else if(!entry.name.startsWith('.')) packageDirectory(child);
    }
  }
  if(!existsSync(join(root,'node_modules'))) throw new Error('Install dependencies before running the security version check.');
  modules(join(root,'node_modules'));
  return Object.fromEntries([...installed].map(([name,versions])=>[name,[...versions].sort()]));
}

export function securityFailures(installed) {
  const failures=[];
  for(const [name,versions] of Object.entries(installed)) for(const version of versions) {
    const match=/^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    const minimum=minimumVersions[name]?.split('.').map(Number);
    const range=vulnerableRanges[name];
    if(!minimum&&!range) continue;
    const actual=match?.slice(1).map(Number);
    if(minimum&&(!actual||compareVersions(actual,minimum)<0)) {
      failures.push(`${name}@${version} is below the required ${minimumVersions[name]}`);
    }
    if(range) {
      if(!actual) failures.push(`${name}@${version} cannot be verified against ${range.advisory}`);
      else if(compareVersions(actual,range.introduced.split('.').map(Number))>=0
        &&compareVersions(actual,range.fixed.split('.').map(Number))<0) {
        failures.push(`${name}@${version} is affected by ${range.advisory}; upgrade to ${range.fixed} or later`);
      }
    }
  }
  return failures;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const installed=scanDependencies(process.cwd());
  const failures=securityFailures(installed);
  for(const [name,versions] of Object.entries(installed)) console.log(`${name}: ${versions.join(', ')||'not installed'}`);
  if(failures.length) {console.error(failures.join('\n'));process.exitCode=1;}
  else console.log('Security version check passed for all reachable copies of the flagged packages and rendering dependencies.');
}
