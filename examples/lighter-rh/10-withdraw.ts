import {
  compareDecimalStrings,
  PerpsClient,
  WithdrawalType,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  LIGHTER_COLLATERAL_ASSETS,
  lighterRhProvider,
  loadLighterWasm,
} from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'lighter-rh',
  categoryId: 'perps',
  amount: '2',
  type: WithdrawalType.STANDARD,
} as const

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [lighterRhProvider({ storage })] })
await loadLighterWasm()

const { provider, categoryId, amount, type } = settings
const request = { provider, address }
const collateralId = String(LIGHTER_COLLATERAL_ASSETS[provider].assetIndex)
// Use the source that the provider returns.
// It identifies the balance to withdraw from.
const sources = await perps.getWithdrawalTypes(request)
const row = sources?.find(
  ({ source }) =>
    source.categoryId === categoryId && source.asset.id === collateralId
)
// Select FAST in settings when Lighter offers it for this holding.
const option = row?.options.find((entry) => entry.type === type)
if (!row || !option) {
  throw new Error(`${type} is not available for this holding.`)
}
if (compareDecimalStrings(amount, option.max) > 0) {
  throw new Error(`The maximum ${type} withdrawal is ${option.max} USDG.`)
}

console.log(
  await perps.withdraw({
    ...request,
    withdrawal: {
      destination: address,
      amount,
      source: row.source,
      withdrawalOptions: option.withdrawalOptions,
    },
  })
)
