// Evaluated by electron-vite, never shipped with the application.
import ts from 'typescript';
import { resolve } from 'node:path';
import type { Rule } from './validate';

export function buildContracts() {
  const entry = resolve('src/shared/types/api.ts');
  const program = ts.createProgram([entry], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    skipLibCheck: true
  });
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(entry)!;
  const api = file.statements.find(
    (n): n is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(n) && n.name.text === 'NovelWorkshopApi'
  )!;
  const of = (s: ts.Symbol) => checker.getTypeOfSymbolAtLocation(s, s.valueDeclaration ?? file);
  const F = ts.TypeFlags;
  function describe(type: ts.Type): Rule {
    if (type.isUnion()) return { any: type.types.map(describe) };
    if (type.isStringLiteral() || type.isNumberLiteral()) return { literal: type.value };
    if (type.flags & F.BooleanLiteral) return { literal: checker.typeToString(type) === 'true' };
    if (type.flags & F.Boolean) return 'boolean';
    if (type.flags & F.String) return 'string';
    if (type.flags & F.Number) return 'number';
    if (type.flags & F.Null) return 'null';
    if (type.flags & (F.Void | F.Undefined)) return 'undefined';
    if (type.flags & F.Unknown) return 'unknown';
    if (checker.isArrayType(type)) return { array: describe(type.getNumberIndexType()!) };
    if (type.flags & (F.Object | F.Intersection))
      return { fields: Object.fromEntries(type.getProperties().map((s) => [s.name, describe(of(s))])) };
    throw new Error('无法生成接口校验 ' + checker.typeToString(type));
  }
  const rules: Record<string, Rule> = {};
  for (const group of checker.getTypeAtLocation(api).getProperties()) {
    for (const method of of(group).getProperties()) {
      if (group.name === 'app' && ['savePreference', 'onCloseRequest'].includes(method.name)) continue;
      const arg = of(method).getCallSignatures()[0]!.parameters[0];
      rules[group.name + ':' + method.name] = arg ? describe(of(arg)) : 'undefined';
    }
  }
  return rules;
}
