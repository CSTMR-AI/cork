import tseslint from 'typescript-eslint'
import { importX } from 'eslint-plugin-import-x'

// Who may import what. Each refusal is a pattern over the import path.
const refuse = (files,group,message) => ({
  files,
  rules:{'no-restricted-imports':['error',{patterns:[{group,message}]}]}
})

export default tseslint.config(
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions:{parserOptions:{projectService:true,tsconfigRootDir:import.meta.dirname}},
    plugins:{'import-x':importX},
    settings:{'import-x/resolver':{node:{extensions:['.ts']}},
      'import-x/parsers':{'@typescript-eslint/parser':['.ts']}},
    rules:{
      'import-x/no-cycle':'error',
      '@typescript-eslint/consistent-type-assertions':['error',{assertionStyle:'never'}],
      '@typescript-eslint/no-explicit-any':'error'
    }
  },
  // Brands are created here and nowhere else.
  {files:['src/values.ts'],rules:{'@typescript-eslint/consistent-type-assertions':'off'}},
  refuse(['src/values.ts'],['./*'],'Values depend on nothing.'),
  refuse(['src/policy.ts'],['./*','!./values.ts'],'The policy depends on values only.'),
  refuse(['src/refund.ts'],['./memory/*'],'Use the ports, not a store.'),
  refuse(['src/memory/*.ts'],['./*','../refund.ts'],'A store owns its rows and knows no other store.')
)
