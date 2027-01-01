import { main, receipt } from './generated/Main.js'

const quantity: bigint = 4n
console.log(main())
console.log(receipt(quantity))
