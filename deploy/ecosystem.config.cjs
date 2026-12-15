// One process on purpose: only one program can own port 25, and live updates are sent from its memory.
module.exports = {
  apps: [{ name: 'dabba-mail', cwd: require('path').join(__dirname, '..'), script: 'server.js', instances: 1, exec_mode: 'fork',
    max_memory_restart: '400M', kill_timeout: 7000, restart_delay: 2000, env: { NODE_ENV: 'production' } }]
};
