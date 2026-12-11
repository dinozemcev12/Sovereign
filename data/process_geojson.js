const { spawnSync } = require('child_process');
const path = require('path');

const result = spawnSync('python', [path.join(__dirname, 'build_2000_boundaries.py')], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
