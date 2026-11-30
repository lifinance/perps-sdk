import { PerpsClient } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { ondoProvider } from '@lifi/perps-sdk-provider-ondo'
import {
  convertQuoteToRoute,
  createClient,
  executeRoute,
  getQuote,
  getToken,
} from '@lifi/sdk'
import { EthereumProvider } from '@lifi/sdk-provider-ethereum'
import { createWalletClient, http, isHex, parseUnits } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum } from 'viem/chains'

const settings = {
  provider: 'ondo',
  token: 'USDC',
  amount: '10',
}

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const account = privateKeyToAccount(privateKey)
const wallet = createWalletClient({
  account,
  chain: arbitrum,
  transport: http(),
})
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [ondoProvider({ storage })] })

const flow = await perps.getDepositFlow({
  provider: settings.provider,
  address: account.address,
})
if (flow?.kind !== 'lifiSwap') {
  throw new Error('Expected a LI.FI deposit route. See 03-onboarding.ts.')
}

const lifi = createClient({
  integrator: 'perps-sdk-examples',
  providers: [EthereumProvider({ getWalletClient: async () => wallet })],
})
const token = await getToken(lifi, arbitrum.id, settings.token)
const quote = await getQuote(lifi, {
  fromChain: arbitrum.id,
  fromToken: token.address,
  fromAmount: parseUnits(settings.amount, token.decimals).toString(),
  fromAddress: account.address,
  toChain: flow.destination.chainId,
  toToken: flow.destination.address,
  toAddress: flow.toAddress ?? account.address,
})
console.log(
  'Deposit route:',
  (await executeRoute(lifi, convertQuoteToRoute(quote))).id
)
