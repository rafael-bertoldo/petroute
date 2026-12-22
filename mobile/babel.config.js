/**
 * Expo's default Babel preset leaves `import()` intact for Metro. Jest then
 * evaluates a native dynamic import, which skips `jest.mock` and fails unless
 * Node is started with `--experimental-vm-modules`. Rewrite `import()` to
 * `require()` only under Jest so notification lazy-load stays testable.
 */
function transformDynamicImportForJest({ types: t }) {
  return {
    name: 'transform-dynamic-import-for-jest',
    visitor: {
      CallExpression(path) {
        if (path.node.callee.type !== 'Import') return;
        const [specifier] = path.node.arguments;
        path.replaceWith(
          t.callExpression(
            t.memberExpression(
              t.callExpression(t.memberExpression(t.identifier('Promise'), t.identifier('resolve')), []),
              t.identifier('then'),
            ),
            [t.arrowFunctionExpression([], t.callExpression(t.identifier('require'), [specifier]))],
          ),
        );
      },
    },
  };
}

module.exports = function (api) {
  api.cache.using(() => process.env.NODE_ENV);
  const isJest = api.caller(
    (caller) => Boolean(caller && (caller.bundler === 'jest' || caller.name === 'babel-jest')),
  );

  return {
    presets: ['expo/internal/babel-preset'],
    plugins: isJest ? [transformDynamicImportForJest] : [],
  };
};
