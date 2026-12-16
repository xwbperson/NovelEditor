import { defineTheme } from '../palette';

export default defineTheme({
  id: 'dusk',
  name: '暮紫',
  scheme: 'dark',
  colors: {
    bg: '#1c1828',
    surface: '#282235',
    layer: '#382f4a',
    ink: '#f2ebff',
    soft: '#d1c6e3',
    muted: '#b0a4c7',
    accent: '#c9a9ff',
    violet: '#f1add4',
    danger: '#ff91ad',
    success: '#80dfba',
    warning: '#f2c383',
    editor: '#231f31',
    paperInk: '#e7dff4',
    contrast: '#241238',
    sky: '#42385b',
    lake: '#554673',
    ridge: '#a685ce',
    deep: '#372d50',
    sun: '#f1a384'
  },
  components: { field: { border: '#504264' }, editor: { toolbar: '#282235' } }
});
