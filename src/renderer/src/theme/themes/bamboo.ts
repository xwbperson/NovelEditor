import { defineTheme } from '../palette';

export default defineTheme({
  id: 'bamboo',
  name: '竹影',
  scheme: 'light',
  colors: {
    bg: '#f0f4ea',
    surface: '#fcfff9',
    layer: '#e3efd8',
    ink: '#233821',
    soft: '#475f43',
    muted: '#5b7358',
    accent: '#386d31',
    violet: '#7955a1',
    danger: '#b53443',
    success: '#13694a',
    warning: '#914c11',
    editor: '#fafcf3',
    paperInk: '#293727',
    contrast: '#ffffff',
    sky: '#eaf3d7',
    lake: '#dcecca',
    ridge: '#719260',
    deep: '#365636',
    sun: '#ed9552'
  },
  components: { field: { border: '#c3d6b6' }, editor: { toolbar: '#fcfff9' } }
});
