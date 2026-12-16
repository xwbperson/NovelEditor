import { defineTheme } from '../palette';

export default defineTheme({
  id: 'celadon',
  name: '青瓷',
  scheme: 'light',
  colors: {
    bg: '#eef6f7',
    surface: '#f9fefd',
    layer: '#e1f1ef',
    ink: '#173d43',
    soft: '#426067',
    muted: '#53757b',
    accent: '#087371',
    violet: '#6354ae',
    danger: '#ae3a52',
    success: '#1c724c',
    warning: '#96500f',
    editor: '#f5fcfa',
    paperInk: '#233e41',
    contrast: '#ffffff',
    sky: '#d8f2ed',
    lake: '#cce6ea',
    ridge: '#4d9294',
    deep: '#1c5257',
    sun: '#f1a460'
  },
  components: { field: { border: '#b7d5d4' }, editor: { toolbar: '#f9fefd' } }
});
