const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../studio/static/app.js'), 'utf8');
const code = source.slice(source.indexOf('function animationHandHeight('), source.indexOf("window.addEventListener('resize',"));

function setup(animated = true) {
  const zone = {clientHeight:800,clientWidth:1200,classList:{contains:n=>animated&&n==='animation-stage'}};
  const board = {style:{height:'720px',width:'480px'}};
  const hand = {style:{}}, label = {textContent:''};
  const elements = {'#drop-zone':zone,'#artboard':board,'#drawing-hand':hand,'#hand-size':{value:'60'},'#zoom-label':label};
  const context=vm.createContext({$:(s)=>elements[s], state:{zoom:1,width:1000,height:1500}, manualZoom:false,maskZoomOffset:{x:0,y:0}});
  vm.runInContext(code,context);
  return {context, board, hand, label};
}

test('la mano conserva su escala respecto al dibujo al variar visor y zoom',()=>{
  const {context}=setup();
  for(const boardHeight of [200, 720]) for(const viewportHeight of [400,800,1200]) for(const zoom of [.5,.75,1]) for(const size of [60,100,140]) {
    const height=context.animationHandHeight(boardHeight,viewportHeight,zoom,size);
    assert.ok(Math.abs(height/boardHeight-1.1*size/100)<1e-12, `${boardHeight}, ${viewportHeight}, ${zoom}, ${size}: ${height}`);
  }
});

test('el zoom de animación queda entre el 50% y el encuadre completo',()=>{
  const {context,label}=setup();
  context.setZoom(2,true); assert.equal(context.state.zoom,1); assert.equal(label.textContent,'100%');
  context.setZoom(.1,true); assert.equal(context.state.zoom,.5); assert.equal(label.textContent,'50%');
  const result=setup(false); result.context.setZoom(2,true); assert.equal(result.context.state.zoom,2);
});
