module.exports = {
  apps: [
    {
      name: 'sillytavern',
      script: './node_modules/sillytavern/server.js',
      cwd: '/var/www/sillytavern',
      args: '--global --port 8000 --listen false --browserLaunchEnabled false',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 3000,
      kill_timeout: 10000,
      max_memory_restart: '640M',
      env: {
        NODE_ENV: 'production',
        SILLYTAVERN_ENABLEFORWARDEDWHITELIST: 'false',
        SILLYTAVERN_HOSTWHITELIST_ENABLED: 'true',
        SILLYTAVERN_HOSTWHITELIST_HOSTS: '["www.wanderingfiction.xyz"]',
        SILLYTAVERN_PRIVATEADDRESSWHITELIST_ENABLED: 'true',
        SILLYTAVERN_LOGGING_MINLOGLEVEL: '1',
      },
      error_file: '/var/www/sillytavern/logs/error.log',
      out_file: '/var/www/sillytavern/logs/out.log',
      merge_logs: true,
      time: true,
    },
  ],
};
