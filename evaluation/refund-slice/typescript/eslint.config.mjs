import { dirname, relative, resolve, sep } from 'node:path'
import tseslint from 'typescript-eslint'
import { importX } from 'eslint-plugin-import-x'

// What each protected file may import. A path counts by the file it names.
const store = ['values.ts','policy.ts','ports.ts']
const allowed = {'values.ts':[],'policy.ts':['values.ts'],
  'ports.ts':['values.ts','policy.ts','refund.ts'],'refund.ts':store,
  'memory/orders.ts':store,'memory/provider.ts':store,'memory/refunds.ts':store}

// Also: `confirm` turns an approval into a moved refund. The policy only declares it, and the
// operation only calls it, inside a call to markMoved. Nothing else may name or pass it.
const boundaries = {create(context) {
  const src = resolve(import.meta.dirname,'src')
  const name = path => relative(src,path).split(sep).join('/')
  const file = name(context.filename)
  const report = (node,message = 'Only the operation confirms a refund.') =>
    context.report({node,message})
  // Refuses a module the file may not import, and says whether it is the policy.
  const policy = node => {
    const source = node.source ?? node.argument
    const path = source.type === 'TSLiteralType' ? source.literal : source
    if (typeof path.value !== 'string') return report(node,'Name the module with a string.')
    const target = path.value.startsWith('.') ?
      name(resolve(dirname(context.filename),path.value)) : path.value
    if (allowed[file] && !allowed[file].includes(target))
      report(node,file+' may not import '+target+'.')
    if (file === 'ports.ts' && (node.importKind ?? node.exportKind) !== 'type')
      report(node,'Ports take types only, with import type.')
    return target === 'policy.ts'
  }
  const never = node => { if (node.source !== null && policy(node)) report(node) }
  const only = (variable,fine) => {
    for (const {identifier} of variable?.references ?? []) if (!fine(identifier)) report(identifier)
  }
  const marks = (id,{parent:call} = id) => call.type === 'CallExpression' && call.callee === id &&
    call.parent.type === 'CallExpression' && call.parent.callee.property?.name === 'markMoved'
  return {
    ImportDeclaration(node) {
      if (!policy(node)) return
      for (const part of node.specifiers) {
        if (part.type !== 'ImportSpecifier') report(part)
        else if ((part.imported.name ?? part.imported.value) !== 'confirm') continue
        else if (file !== 'refund.ts' || part.local.name !== 'confirm') report(part)
        else {
          const [confirm] = context.sourceCode.getDeclaredVariables(part)
          only(confirm,id => id === confirm.references[0].identifier && marks(id))
        }
      }
    },
    ImportExpression:never,TSImportType:never,ExportAllDeclaration:never,ExportNamedDeclaration:never,
    TSImportEqualsDeclaration:node => report(node),
    'Program:exit'(node) {
      if (!allowed[file]) report(node,file+' has no boundary entry.')
      if (file !== 'policy.ts') return
      const names = context.sourceCode.getScope(node).childScopes[0].set
      only(names.get('confirm'),id => id.parent.id === id)
      // Only `confirm` makes a moved refund.
      const made = names.get('confirm')?.defs[0].node
      only(names.get('MovedRefund'),({parent}) => parent.type === 'TSTypeReference' ||
        parent.parent?.exportKind === 'type' ||
        parent.type === 'NewExpression' && parent.parent.parent === made)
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
    rules:{'refund/boundaries':'error','import-x/no-cycle':'error',
      '@typescript-eslint/consistent-type-assertions':['error',{assertionStyle:'never'}],
      '@typescript-eslint/no-explicit-any':'error',
      // Other ways to give a value a type it does not have.
      '@typescript-eslint/ban-ts-comment':['error',
        {'ts-expect-error':true,'ts-ignore':true,'ts-nocheck':true}],
      'no-restricted-globals':['error','JSON','Reflect','globalThis','eval','Function'],
      'no-restricted-syntax':['error','TSTypePredicate','TSDeclareFunction','TSModuleDeclaration',
        'TSMethodSignature','MethodDefinition[kind="method"]',
        // Object only to freeze a value or collect entries, by name.
        'MemberExpression[object.name="Object"][property.name!=/^(freeze|fromEntries)$/]',
        ':not(MemberExpression) > Identifier[name="Object"]','[declare=true]']
    }
  },
  {files:['src/values.ts'],  // Brands are created here and nowhere else.
    // Its brands are declared, not made.
    rules:{'@typescript-eslint/consistent-type-assertions':'off','no-restricted-syntax':'off'}}
)
