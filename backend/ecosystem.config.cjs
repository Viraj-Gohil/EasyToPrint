/**
 * PM2 Production Ecosystem Configuration for EasyToPrint Backend (AWS Lightsail)
 * Start:  pm2 start ecosystem.config.cjs --env production
 * Reload: pm2 reload easytoprint-api --update-env
 */
module.exports = {
  apps: [
    {
      name: 'easytoprint-api',
      script: './dist/server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      kill_timeout: 12000,
      listen_timeout: 10000,
      merge_logs: true,
      time: true,
      out_file: './logs/api-out.log',
      error_file: './logs/api-error.log',
      env: {
        NODE_ENV: 'development',
        PORT: 5000,
        TZ: 'Asia/Kolkata',
      },
      env_production: {
        NODE_ENV: 'production',
        PORT: 5000,
        TRUST_PROXY: 'true',
        TZ: 'Asia/Kolkata',
      },
    },
  ],
};
