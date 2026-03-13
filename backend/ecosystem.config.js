module.exports = {
  apps: [{
    name: 'netra-pos',
    script: 'src/server.js',
    instances: process.env.PM2_INSTANCES || 2,
    exec_mode: 'cluster',
    max_memory_restart: '500M',
    kill_timeout: 15000,
    listen_timeout: 10000,
    exp_backoff_restart_delay: 200,
    env: {
      NODE_ENV: 'development',
    },
    env_production: {
      NODE_ENV: 'production',
    },
  }],
};
