const path = require('path');

/**
 * Admin app bundle (assets/js/app.js).
 *
 * React, ReactDOM and wp.i18n come from WordPress (script handles "react", "react-dom",
 * "wp-i18n"), so no second React runtime is bundled. WordPress 6.0/6.1 ship React 17
 * (no createRoot); src/index.jsx feature-detects the rendering API. JSX uses the classic
 * runtime (React.createElement) because WordPress before 6.6 has no "react-jsx-runtime" handle.
 */
module.exports = (env, argv) => {
  const isProduction = argv.mode === 'production';
  let minimizer = [];
  if (isProduction) {
    let MinimizerPlugin = null;
    try {
      // Bundled with webpack 5.10x+ (replaces terser-webpack-plugin).
      MinimizerPlugin = require('minimizer-webpack-plugin');
    } catch (e) {
      MinimizerPlugin = require('terser-webpack-plugin');
    }
    minimizer = [
      new MinimizerPlugin({
        // Third-party license notices go to app.js.LICENSE.txt (shipped).
        extractComments: true,
        minimizerOptions: {
          // Keep "translators:" comments so make-pot can pass them to translators.
          format: { comments: /translators:/i },
        },
      }),
    ];
  }

  return {
    entry: './src/index.jsx',
    output: {
      path: path.resolve(__dirname, '../assets/js'),
      filename: 'app.js',
    },
    module: {
      rules: [
        {
          test: /\.(js|jsx)$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              babelrc: false,
              presets: [
                ['@babel/preset-env'],
                ['@babel/preset-react', { runtime: 'classic' }],
              ],
            },
          },
        },
      ],
    },
    resolve: {
      extensions: ['.js', '.jsx'],
    },
    externals: {
      react: 'React',
      'react-dom': 'ReactDOM',
      '@wordpress/i18n': ['wp', 'i18n'],
    },
    optimization: {
      minimize: isProduction,
      minimizer,
    },
    devtool: isProduction ? false : 'source-map',
    mode: isProduction ? 'production' : 'development',
    watch: !isProduction,
  };
};
