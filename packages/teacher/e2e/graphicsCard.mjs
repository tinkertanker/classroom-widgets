// The app draws 3D only with a graphics card, which CI and cloud machines lack.
// With Chrome's --enable-unsafe-swiftshader, this init script passes the
// processor's drawing off as a card's, so that the 3D itself can be tested.
export const pretendGraphicsCard = () => {
  const read = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (name) {
    return name === 0x9246 ? 'Graphics card' : read.call(this, name);
  };
};
