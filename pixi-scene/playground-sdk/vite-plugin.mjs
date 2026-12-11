function literal(node) {
    if (node?.type === 'Literal') return node.value;
    if (node?.type === 'UnaryExpression' && node.operator === '-') return -literal(node.argument);
    if (node?.type === 'ArrayExpression') return node.elements.map(literal);
    if (node?.type === 'ObjectExpression') return Object.fromEntries(node.properties.map(p => {
        if (p.type !== 'Property' || p.computed) throw Error('Use literal playgroundField options.');
        return [p.key.name ?? p.key.value, literal(p.value)];
    }));
    throw Error('playgroundField needs a literal key, default and options.');
}

export function playgroundFields() {
    const fields = new Map();
    return {
        name: 'playground-fields', apply: 'build', enforce: 'post',
        buildStart() { fields.clear(); },
        transform(code, id) {
            if (!code.includes('playgroundField') || id.includes('/node_modules/')) return;
            const ast = this.parse(code);
            const names = new Set(ast.body.filter(n => n.type === 'ImportDeclaration')
                .flatMap(n => n.specifiers.filter(s => s.imported?.name === 'playgroundField').map(s => s.local.name)));
            if (!names.size) return;
            function walk(node) {
                if (!node || typeof node !== 'object') return;
                if (node.type === 'CallExpression' && names.has(node.callee.name)) {
                    const [key, value, options = {}] = node.arguments.map(literal);
                    if (fields.has(key)) throw Error('Duplicate playgroundField: ' + key);
                    const type = options.type ?? ({string:'text', number:'number', boolean:'boolean'})[typeof value];
                    fields.set(key, {...options, key, type, default:value});
                }
                for (const child of Object.values(node)) {
                    if (Array.isArray(child)) child.forEach(walk);
                    else if (child?.type) walk(child);
                }
            }
            walk(ast);
        },
        generateBundle: {order:'post', handler(_, bundle) {
            const json = JSON.stringify({fields:[...fields.values()]}).replace(/</g,'\\u003c');
            for (const file of Object.values(bundle)) {
                if (file.type === 'asset' && file.fileName.endsWith('.html')) {
                    file.source = String(file.source).replace('</head>', () =>
                        '<script type="application/json" id="playground-fields">'+json+'</script></head>');
                }
            }
        }}
    };
}
