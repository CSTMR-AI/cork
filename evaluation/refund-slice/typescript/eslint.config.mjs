import { dirname, relative, resolve, sep } from 'node:path'
import tseslint from 'typescript-eslint'
import { importX } from 'eslint-plugin-import-x'

// What each protected file may import. A path counts by the file it names.
const store = ['values.ts','policy.ts','ports.ts']
const allowed = {
  'values.ts':[],
  'policy.ts':['values.ts'],
  'ports.ts':['values.ts','policy.ts','refund.ts'],
  'refund.ts':store,
  'memory/orders.ts':store,
  'memory/provider.ts':store,
  'memory/refunds.ts':store
}

// Also: only the operation may take `confirm`, which turns an approval into a moved refund.
const boundaries = {create(context) {
  const src = resolve(import.meta.dirname,'src')
  const name = path => relative(src,path).split(sep).join('/')
  const file = name(context.filename)
  const check = node => {
    const report = message => context.report({node,message})
    const path = node.source.type === 'TSLiteralType' ? node.source.literal : node.source
    if (typeof path?.value !== 'string') return report('Name the module with a string.')
    const target = path.value.startsWith('.') ?
      name(resolve(dirname(context.filename),path.value)) : path.value
    if (allowed[file] && !allowed[file].includes(target)) report(file+' may not import '+target+'.')
    if (target !== 'policy.ts') return
    const named = (node.specifiers ?? []).every(part => part.type !== 'ImportNamespaceSpecifier' &&
      (part.imported ?? part.local).name !== 'confirm')
    const plain = node.type === 'ImportDeclaration'
    if (file === 'refund.ts' ? !plain : !named || !plain && node.type !== 'ExportNamedDeclaration')
      report('Only the operation confirms a refund.')
  }
  return {
    ImportDeclaration:check,
    ImportExpression:check,
    TSImportType:node => check({...node,source:node.source ?? node.argument}),
    ExportAllDeclaration:check,
    ExportNamedDeclaration(node) {
      if (node.source) check(node)
      else if (node.specifiers.some(part => part.local.name === 'confirm'))
        context.report({node,message:'Only the operation confirms a refund.'})
    }
  }
}}

export default tseslint.config(
  ...tseslint.configs.strictTypeChecked,
  {
    linterOptions:{noInlineConfig:true},
    languageOptions:{parserOptions:{projectService:true,tsconfigRootDir:import.meta.dirname}},
    plugins:{'import-x':importX,refund:{rules:{boundaries}}},
    settings:{'import-x/resolver':{node:{extensions:['.ts']}},
      'import-x/parsers':{'@typescript-eslint/parser':['.ts']}},
    rules:{
      'refund/boundaries':'error',
      'import-x/no-cycle':'error',
      '@typescript-eslint/consistent-type-assertions':['error',{assertionStyle:'never'}],
      '@typescript-eslint/no-explicit-any':'error'
    }
  },
  // Brands are created here and nowhere else.
  {files:['src/values.ts'],rules:{'@typescript-eslint/consistent-type-assertions':'off'}}
)
