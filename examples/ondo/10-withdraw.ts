import { isSubmittedOrAccepted, PerpsClient } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { ondoProvider } from '@lifi/perps-sdk-provider-ondo'
import { createWalletClient, http, isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'

const settings = { provider: 'ondo', amount: '2' }

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const account = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [ondoProvider({ storage })] })
perps.setUserWallet(
  createWalletClient({ account, chain: mainnet, transport: http() })
)

const request = { provider: settings.provider, address: account.address }
// If Ondo requires a withdrawal address, add it with perps.execute
// before you withdraw.
const flow = await perps.getWithdrawFlow(request)
if (flow?.kind === 'setupRequired') {
  for (const action of flow.setup) {
    const { results } = await perps.execute({ ...request, action, params: {} })
    if (results.some((result) => !isSubmittedOrAccepted(result))) {
      throw new Error(`Withdrawal setup failed: ${action}`, { cause: results })
    }
  }
}

// Use the source that the provider returns.
// It identifies the balance to withdraw from.
const balances = await perps.getWithdrawableBalances(request)
const source = balances?.find(({ asset }) => asset.displaySymbol === 'USDC')
if (!source) {
  throw new Error('No withdrawable USDC.')
}

console.log(
  await perps.withdraw({
    ...request,
    withdrawal: {
      destination: account.address,
      amount: settings.amount,
      source,
    },
  })
)
