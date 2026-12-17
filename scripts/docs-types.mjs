// Public contracts come from the TypeScript compiler, never prose heuristics.
import ts from 'typescript-compiler-api';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/**
 * A file's repo-relative path with `/` separators.  TypeScript reports
 * `/` paths on every platform, so on Windows a native `join(ROOT, 'src/')`
 * prefix matched no source file and no contract was collected.
 */
const repoPath = (file) => relative(ROOT, file).split(sep).join('/');

export function readContracts() {
  const config = ts.readConfigFile(
    join(ROOT, 'tsconfig.json'),
    ts.sys.readFile,
  );
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const checker = program.getTypeChecker();
  const exports = new Set(
    checker
      .getExportsOfModule(
        checker.getSymbolAtLocation(
          program.getSourceFile(join(ROOT, 'src/index.mts')),
        ),
      )
      .map((symbol) => symbol.name),
  );
  const members = new Map();
  const types = new Map();
  const flags = ts.TypeFormatFlags.NoTruncation;
  const typeText = (node) =>
    checker.typeToString(checker.getTypeAtLocation(node), node, flags);
  const description = (symbol) =>
    ts.displayPartsToString(symbol?.getDocumentationComment(checker) ?? []);
  const fields = (type, location) =>
    checker
      .getPropertiesOfType(type)
      .filter((symbol) => {
        const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
        return (
          declaration &&
          !ts.isMethodDeclaration(declaration) &&
          !ts.isMethodSignature(declaration) &&
          !symbol.name.startsWith('_')
        );
      })
      .map((symbol) => ({
        name: symbol.name,
        type:
          (symbol.valueDeclaration ?? symbol.declarations?.[0])?.type
            ?.getText()
            .replace(/\s+/g, ' ') ??
          checker
            .typeToString(
              checker.getTypeOfSymbolAtLocation(symbol, location),
              location,
              flags,
            )
            .replace(/import\("[^"]+"\)\./g, ''),
        optional: !!(symbol.flags & ts.SymbolFlags.Optional),
        descr: description(symbol),
      }));
  function optionFields(param) {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(param));
    const alternatives = type.isUnion() ? type.types : [type];
    const entries = alternatives
      .filter((part) => {
        if (
          !(part.flags & ts.TypeFlags.Object) ||
          checker.getSignaturesOfType(part, ts.SignatureKind.Call).length
        )
          return false;
        if (checker.isArrayType(part) || checker.isTupleType(part))
          return false;
        const declarations = [
          ...(part.getSymbol()?.declarations ?? []),
          ...(part.aliasSymbol?.declarations ?? []),
        ];
        return declarations.some(
          (node) =>
            repoPath(node.getSourceFile().fileName).startsWith('src/') &&
            (ts.isInterfaceDeclaration(node) ||
              ts.isTypeLiteralNode(node) ||
              ts.isMappedTypeNode(node) ||
              ts.isTypeAliasDeclaration(node)),
        );
      })
      .flatMap((part) => fields(part, param));
    return [...new Map(entries.map((entry) => [entry.name, entry])).values()];
  }
  function tupleCalls(declaration) {
    const parameters = declaration?.parameters ?? [];
    const rest = parameters.find((param) => param.dotDotDotToken);
    if (!rest) return undefined;
    const type = checker.getTypeAtLocation(rest);
    const variants = type.isUnion() ? type.types : [type];
    if (!variants.every((part) => checker.isTupleType(part))) return undefined;
    return variants.map((part) =>
      checker.getTypeArguments(part).map((element, index) => {
        const label = part.target.labeledElementDeclarations?.[index];
        const text = checker
          .typeToString(element, rest, flags)
          .replace(/import\("[^"]+"\)\./g, '');
        return {
          name:
            label?.name?.getText() ??
            (text === 'string' ? 'key' : index ? 'value' : 'values'),
          type: text,
          descr:
            label?.jsDoc
              ?.map((doc) =>
                typeof doc.comment === 'string' ? doc.comment : '',
              )
              .join(' ') ?? '',
          optional: !!(
            part.target.elementFlags[index] & ts.ElementFlags.Optional
          ),
        };
      }),
    );
  }
  for (const source of program.getSourceFiles()) {
    const rel = repoPath(source.fileName);
    if (!rel.startsWith('src/')) continue;
    function visit(node) {
      if (
        ts.isMethodDeclaration(node) ||
        ts.isGetAccessorDeclaration(node) ||
        ts.isPropertyDeclaration(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isVariableStatement(node)
      ) {
        const line =
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        // getStart includes JSDoc? TS excludes it; modifiers are on the declaration line.
        const declaration = ts.isVariableStatement(node)
          ? node.declarationList.declarations[0]?.initializer
          : node;
        const propertySignatures = ts.isPropertyDeclaration(node)
          ? checker.getSignaturesOfType(
              checker.getTypeAtLocation(node),
              ts.SignatureKind.Call,
            )
          : [];
        const callable =
          propertySignatures.length > 0 ||
          (!!declaration &&
            (ts.isMethodDeclaration(declaration) ||
              ts.isFunctionDeclaration(declaration) ||
              ts.isArrowFunction(declaration)));
        const signature =
          propertySignatures[0] ??
          (callable ? checker.getSignatureFromDeclaration(declaration) : null);
        members.set(`${rel}:${line}`, {
          callable,
          callForms: tupleCalls(declaration),
          typeParameters:
            declaration?.typeParameters
              ?.map((type) => type.getText(source))
              .join(', ') ?? '',
          args: (declaration?.parameters ?? []).map((param) => ({
            name: param.name.getText(source),
            type:
              param.type?.getText(source).replace(/\s+/g, ' ') ??
              typeText(param),
            optional: !!(param.questionToken || param.initializer),
            rest: !!param.dotDotDotToken,
            ...(param.initializer
              ? { default: param.initializer.getText(source) }
              : {}),
            fields: optionFields(param),
          })),
          returnType: propertySignatures.length
            ? checker.typeToString(
                checker.getReturnTypeOfSignature(signature),
                node,
                flags,
              )
            : (declaration?.type?.getText(source).replace(/\s+/g, ' ') ??
              (signature
                ? checker.typeToString(
                    checker.getReturnTypeOfSignature(signature),
                    node,
                    flags,
                  )
                : typeText(node))),
        });
      }
      if (
        (ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isClassDeclaration(node)) &&
        node.name &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        const symbol = checker.getSymbolAtLocation(node.name);
        types.set(node.name.text, {
          name: node.name.text,
          descr: description(symbol),
          fields: ts.isClassDeclaration(node)
            ? []
            : fields(checker.getTypeAtLocation(node), node),
          source: rel,
        });
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return {
    members,
    types: [...types.values()].filter((type) => exports.has(type.name)),
  };
}
