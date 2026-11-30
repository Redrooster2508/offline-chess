/*
 * The piece set: SVGs drawn for this app on a 45 x 45 grid, installed as CSS
 * classes (.wK, .bN, ...) that set a background image.
 */
var Pieces = (function () {
  'use strict';

  var BASE = '<path d="M10 39.5v-2.1c0-1.4 1-2.4 2.4-2.4h20.2c1.4 0 2.4 1 2.4 2.4v2.1z"/>';

  // Body shapes use the outline style; parts marked class="d" are detail
  // lines, which are light on dark pieces.
  var SHAPES = {
    P: BASE +
      '<path d="M17.8 22.5h9.4c-.3 4.2 1.6 7.6 5.2 10.4.8.6 1.1 1.3 1.1 2.1H11.5c0-.8.3-1.5 1.1-2.1 3.6-2.8 5.5-6.2 5.2-10.4z"/>' +
      '<path d="M15.6 19.2h13.8a1.8 1.8 0 0 1 0 3.6H15.6a1.8 1.8 0 0 1 0-3.6z"/>' +
      '<circle cx="22.5" cy="13.6" r="5.4"/>',
    R: '<path d="M9.5 39.5v-2.3c0-1.5 1-2.5 2.5-2.5h21c1.5 0 2.5 1 2.5 2.5v2.3z"/>' +
      '<path d="M12.2 34.7l1.6-3.7h17.4l1.6 3.7z"/>' +
      '<path d="M15.2 31l1.1-13h12.4l1.1 13z"/>' +
      '<path d="M13.2 18l1.6-3.2h15.4l1.6 3.2z"/>' +
      '<path d="M13 14.8V8.5h4.3v2.9h3.1V8.5h4.2v2.9h3.1V8.5H32v6.3z"/>',
    B: BASE +
      '<path d="M14.8 31.6c3.4-1.3 12-1.3 15.4 0l.9 3.4H13.9z"/>' +
      '<path d="M22.5 10.2c-5 3.4-9.2 8.6-9.2 13.6 0 3.7 2 6.2 4.4 7.6h9.6c2.4-1.4 4.4-3.9 4.4-7.6 0-5-4.2-10.2-9.2-13.6z"/>' +
      '<circle cx="22.5" cy="7.6" r="2.7"/>' +
      '<path class="d" d="M26.2 14.8l-4.9 5.6M18.2 26.6h8.6" fill="none"/>',
    N: BASE +
      '<path d="M31 35c.5-5.7 2.4-11.2.9-16.9-1.3-5-5-8.6-9-10l-1-4-2.9 3.9c-2.2.5-4.1 1.7-5.4 3.4l-3.8 5.3c-1.4 1.8-1.8 3.8-1.1 5.4.7 1.6 2.6 2.3 4.3 1.7l2.3-.8c1.3-.5 2.6-1 3.8-1.9.3 3.6-2 6.5-4.8 8.8-1.2 1-1.8 2.4-1.8 5.1z"/>' +
      '<path class="d" d="M24.4 10.3c3.7 2.4 5.7 6.1 5.6 10.9M12.3 20.7l.1.1" fill="none"/>' +
      '<circle class="e" cx="18.6" cy="14.3" r="1.3"/>',
    Q: BASE +
      '<path d="M13.5 35c.6-2.2 1.3-3.4 2-4.2h14c.7.8 1.4 2 2 4.2z"/>' +
      '<path d="M15.5 30.8L10.5 15.5l5.1 7.1.8-10.4 3.4 9.2 2.7-10.4 2.7 10.4 3.4-9.2.8 10.4 5.1-7.1-5 15.3c-4.5-1.2-9.5-1.2-14 0z"/>' +
      '<circle cx="10.4" cy="14.2" r="2.2"/><circle cx="16.4" cy="10.7" r="2.2"/><circle cx="22.5" cy="9.4" r="2.2"/>' +
      '<circle cx="28.6" cy="10.7" r="2.2"/><circle cx="34.6" cy="14.2" r="2.2"/>' +
      '<path class="d" d="M15.8 27.4c4.4-1.2 9-1.2 13.4 0" fill="none"/>',
    K: BASE +
      '<path d="M13 35c.5-1.9 1.2-3.2 1.9-4.1h15.2c.7.9 1.4 2.2 1.9 4.1z"/>' +
      '<path d="M14.9 30.9c-4.4-3.2-6.8-7.3-5.3-11.2 1.6-4.1 6.6-5 9.6-2.4 1.5 1.3 2.6 3.1 3.3 5.3.7-2.2 1.8-4 3.3-5.3 3-2.6 8-1.7 9.6 2.4 1.5 3.9-.9 8-5.3 11.2-4.9-1.4-10.3-1.4-15.2 0z"/>' +
      '<path d="M22.5 22.8c-1.1-2.6-2.7-4.8-2.7-6.7 0-1.6 1.2-2.9 2.7-2.9s2.7 1.3 2.7 2.9c0 1.9-1.6 4.1-2.7 6.7z"/>' +
      '<path d="M21.3 3.6h2.4v2.7h2.7v2.4h-2.7v3.7h-2.4V8.7h-2.7V6.3h2.7z"/>' +
      '<path class="d" d="M15.3 27.6c4.7-1.3 9.7-1.3 14.4 0" fill="none"/>'
  };

  var STYLE = {
    w: { fill: '#f8f6f1', stroke: '#26221d', detail: '#26221d' },
    b: { fill: '#34302b', stroke: '#110f0d', detail: '#d9d2c5' }
  };

  function svg(code) {
    var s = STYLE[code[0]];
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45">' +
      '<style>g{fill:' + s.fill + ';stroke:' + s.stroke + ';stroke-width:1.5;stroke-linejoin:round;stroke-linecap:round}' +
      '.d{stroke:' + s.detail + ';stroke-width:1.4}.e{fill:' + s.detail + ';stroke:none}</style>' +
      '<g>' + SHAPES[code[1]] + '</g></svg>';
  }

  function url(code) {
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg(code)).replace(/'/g, '%27') + '")';
  }

  function install() {
    var css = '';
    ['w', 'b'].forEach(function (c) {
      'PNBRQK'.split('').forEach(function (t) { css += '.' + c + t + '{background-image:' + url(c + t) + '}\n'; });
    });
    var style = document.createElement('style');
    style.id = 'piece-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }

  return { install: install, svg: svg };
})();
