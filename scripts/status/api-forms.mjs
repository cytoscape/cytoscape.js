// JavaScript call forms share the compiler-derived TypeScript contracts.
// Receiver names communicate which elements an operation reads or writes.
const singular = new Set(
  `id group json isNode isEdge isLoop isSimple removed inside width height renderedWidth renderedHeight renderedOuterWidth renderedOuterHeight padding paddedWidth paddedHeight outerWidth outerHeight numericStyle renderedStyle effectiveOpacity transparent takesUpSpace interactive label midpoint renderedMidpoint sourceEndpoint targetEndpoint renderedSourceEndpoint renderedTargetEndpoint controlPoints renderedControlPoints segmentPoints renderedSegmentPoints selected selectable grabbable grabbed visible hidden locked active pannable emphasized source target component isParent isChildless isChild collapsed insideCollapsed isOrphan layoutDimensions degree indegree outdegree`.split(
    ' ',
  ),
);

export function callName(name, params) {
  if (!name.startsWith('eles.')) return name;
  const member = name.slice(5);
  const dataRead =
    ['data', 'scratch', 'style'].includes(member) &&
    (params.length === 0 ||
      (params.length === 1 && ['key', 'name', 'ns'].includes(params[0].name)));
  const positionRead =
    ['position', 'relativePosition', 'renderedPosition'].includes(member) &&
    (params.length === 0 || (params.length === 1 && params[0].name === 'dim'));
  return singular.has(member) || dataRead || positionRead
    ? `ele.${member}`
    : name;
}

function forms(name, format) {
  const member = name.split('.').at(-1);
  if (
    [
      'removeData',
      'removeScratch',
      'removeStyle',
      'removeAllListeners',
    ].includes(member) &&
    format.args.length === 1 &&
    format.args[0].optional
  )
    return [[], [{ ...format.args[0], optional: false }]];
  if (
    ['position', 'relativePosition', 'renderedPosition'].includes(member) &&
    format.args.some((arg) => arg.optional)
  )
    return [
      [],
      [{ name: 'dim', type: 'string' }],
      [{ name: 'position', type: 'Position' }],
      [
        { name: 'dim', type: 'string' },
        { name: 'value', type: 'number' },
      ],
    ];
  if (name === 'cy.zoom' && format.args[0]?.name === 'zoom')
    return [
      [],
      [{ name: 'level', type: 'number' }],
      [{ name: 'options', type: 'ZoomOptions' }],
    ];
  if (
    format.args.length === 1 &&
    format.args[0].optional &&
    (/\| this\b/.test(format.returnType) || name === 'cy.style')
  )
    return [[], [{ ...format.args[0], optional: false }]];
  return format.callForms ?? [format.args];
}

function title(name, params, format) {
  const member = name.split('.').at(-1);
  if (name === 'cy.style')
    return params.length ? 'Install a stylesheet' : 'Get the style engine';
  if (member.endsWith('Enabled')) {
    const noun = member
      .slice(0, -7)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase();
    return params.length
      ? `Enable or disable ${noun}`
      : `Check whether ${noun} is enabled`;
  }
  if (member === 'boxSelectionIncludesLabels')
    return params.length
      ? 'Include or exclude labels in box selection'
      : 'Check whether box selection includes labels';
  if (member === 'pointerCursors')
    return params.length ? 'Set cursor settings' : 'Get cursor settings';

  if (
    [
      'removeData',
      'removeScratch',
      'removeStyle',
      'removeAllListeners',
    ].includes(member)
  )
    return member === 'removeAllListeners'
      ? params.length
        ? 'Remove listeners for named events'
        : 'Remove all listeners'
      : params.length
        ? 'Remove the specified keys'
        : 'Remove all keys';
  if (['data', 'scratch', 'style'].includes(member)) {
    const noun = member === 'scratch' ? 'scratch data' : member;
    if (!params.length) return `Get all ${noun}`;
    if (params.length > 1)
      return `Set ${noun} by ${member === 'style' ? 'name' : 'key'}`;
    return ['key', 'name', 'ns'].includes(params[0].name)
      ? `Get ${noun} by ${member === 'style' ? 'name' : 'key'}`
      : `Set several ${noun} fields`;
  }
  if (['position', 'relativePosition', 'renderedPosition'].includes(member))
    return !params.length
      ? 'Get the position'
      : params.length === 2
        ? 'Set one coordinate'
        : params[0].name === 'dim'
          ? 'Get one coordinate'
          : 'Set the position';
  if (member === 'pan')
    return params.length ? 'Set the pan position' : 'Get the pan position';
  if (name === 'cy.zoom')
    return !params.length
      ? 'Get the zoom level'
      : params[0].name === 'options'
        ? 'Zoom about a position'
        : 'Set the zoom level';
  if (['cy.on', 'cy.one', 'cy.off'].includes(name))
    return params.some((p) => p.name === 'predicate')
      ? `${name === 'cy.off' ? 'Remove' : 'Bind'} a delegated listener`
      : `${name === 'cy.off' ? 'Remove' : 'Bind'} a direct listener`;
  if (
    format.args.length === 1 &&
    format.args[0].optional &&
    /\| this\b/.test(format.returnType)
  )
    return `${params.length ? 'Set' : 'Get'} ${member.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`;
  return (format.descr ?? '')
    .replace(/[`*_]/g, '')
    .split(/\n\s*\n|\.\s|\.$/)[0]
    .replace(/\s+/g, ' ')
    .trim();
}

/** Group typing-only overloads under one JavaScript invocation. */
export function memberForms(fn, name) {
  const grouped = new Map();
  for (const [index, format] of fn.formats.entries())
    for (const params of forms(fn.name, format)) {
      const receiver = callName(name, params);
      const call = `${receiver}${format.callable === false ? '' : `(${params.map((p) => `${p.rest ? '...' : ''}${p.name}${p.optional ? '?' : ''}`).join(', ')})`}`;
      const identity = call.replaceAll('?', '');
      let group = grouped.get(identity);
      if (!group)
        grouped.set(
          identity,
          (group = {
            call,
            title: title(fn.name, params, format),
            variants: [],
          }),
        );
      const signature = `${receiver}${format.typeParameters ? `<${format.typeParameters}>` : ''}${format.callable ? `(${params.map((arg) => `${arg.rest ? '...' : ''}${arg.name}${arg.optional ? '?' : ''}: ${arg.type}`).join(', ')})` : ''}${format.returnType ? `: ${format.returnType}` : ''}`;
      if (!group.variants.some((v) => v.index === index))
        group.variants.push({
          format: {
            ...format,
            args: params.map((param) => ({
              ...format.args.find((arg) => arg.name === param.name),
              ...param,
            })),
          },
          params,
          signature,
          index,
          direct:
            !format.callForms &&
            format.args.length === params.length &&
            format.args.every(
              (arg, i) =>
                arg.name === params[i].name &&
                arg.type === params[i].type &&
                arg.optional === params[i].optional,
            ),
          label:
            fn.name === 'eles.data' &&
            params.length === 1 &&
            params[0].name === 'key'
              ? format.args[0].type === 'FirstClassKey'
                ? 'Built-in field'
                : 'Application field'
              : fn.name === 'cytoscape'
                ? index === 0
                  ? 'Full entry'
                  : index === 1
                    ? 'Headless entry'
                    : 'Headless GPU entry'
                : '',
        });
    }
  for (const group of grouped.values()) {
    // Exact public overloads own their call form. Keep distinct generic field
    // overloads, but hide broad compatibility signatures already covered by them.
    const exact = group.variants.filter((variant) => variant.direct);
    if (exact.length) group.variants = exact;
    // Typing-only variants share prose and examples at render time.
  }
  return [...grouped.values()];
}
