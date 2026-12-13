const fs = require('fs');
const ts = require('typescript');
const vm = require('vm');
const assert = require('node:assert/strict');
let handlers;
const exportsObject = {};
const source = ts.transpileModule(fs.readFileSync('src/components/SwipeTabScreen.tsx', 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
vm.runInNewContext(source, {exports: exportsObject, require: name => {
  if (name === 'react') return {useMemo: fn => fn(), useRef: current => ({current})};
  if (name === 'react-native') return {View: 'View', PanResponder: {create: h => {handlers = h; return {panHandlers: {}};}}};
  if (name === 'react/jsx-runtime') return {jsx: () => null};
  throw new Error(name);
}});
let target;
function setup(routeName) { target = undefined; exportsObject.SwipeTabScreen({routeName, onNavigate: name => {target = name;}}); handlers.onStartShouldSetPanResponderCapture(); }
function drag(dx, dy=0, numberActiveTouches=1) { return {dx,dy,numberActiveTouches}; }
setup('products'); assert(handlers.onMoveShouldSetPanResponderCapture(null,drag(-80))); handlers.onPanResponderRelease(null,drag(-80)); assert.equal(target,'recipes');
setup('products'); handlers.onPanResponderRelease(null,drag(80)); assert.equal(target,'ingredients');
setup('dashboard'); handlers.onPanResponderRelease(null,drag(80)); assert.equal(target,undefined);
setup('reports'); handlers.onPanResponderRelease(null,drag(-80)); assert.equal(target,undefined);
setup('products'); assert.equal(handlers.onMoveShouldSetPanResponderCapture(null,drag(2,40)),false); assert.equal(handlers.onMoveShouldSetPanResponderCapture(null,drag(90,3)),false);
setup('products'); assert.equal(handlers.onMoveShouldSetPanResponderCapture(null,drag(80,0,2)),false); handlers.onPanResponderRelease(null,drag(40)); assert.equal(target,undefined);
setup('unknown'); handlers.onPanResponderRelease(null,drag(80)); assert.equal(target,undefined);
console.log('Swipe tests passed: directions, boundaries, vertical lock, multitouch, short drag, unknown route');
