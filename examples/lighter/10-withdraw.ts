import { PerpsClient, WithdrawalType } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  LIGHTER_COLLATERAL_ASSETS,
  lighterProvider,
  loadLighterWasm,
} from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'lighter',
  categoryId: 'perps',
  amount: '2',
} as const

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [lighterProvider({ storage })] })
await loadLighterWasm()

const { provider, categoryId, amount } = settings
const request = { provider, address }
const collateralId = String(LIGHTER_COLLATERAL_ASSETS[provider].assetIndex)
const sources = await perps.getWithdrawalTypes(request)
const row = sources?.find(
  ({ source }) =>
    source.categoryId === categoryId && source.asset.id === collateralId
)
// Lighter offers FAST only when its fast-withdraw operator accepts the account.
const option =
  row?.options.find(({ type }) => type === WithdrawalType.FAST) ??
  row?.options.find(({ type }) => type === WithdrawalType.STANDARD)
if (!row || !option) {
  throw new Error('No withdrawable USDC.')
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
