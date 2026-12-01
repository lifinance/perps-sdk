import { PerpsClient } from '@lifi/perps-sdk'
import { lighterProvider } from '@lifi/perps-sdk-provider-lighter'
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
  provider: 'lighter',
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
const perps = new PerpsClient({ providers: [lighterProvider()] })

const flow = await perps.getDepositFlow({
  provider: settings.provider,
  address: account.address,
})
if (flow?.kind !== 'lifiSwap') {
  throw new Error('Make the first deposit in 03-onboarding.ts.')
}

const lifi = createClient({
  integrator: 'perps-sdk-examples',
  providers: [EthereumProvider({ getWalletClient: async () => wallet })],
})
const token = await getToken(lifi, arbitrum.id, settings.token)
// Use the destination from the deposit flow. It tells LI.FI where to send the funds.
const quote = await getQuote(lifi, {
  fromChain: arbitrum.id,
  fromToken: token.address,
  fromAmount: parseUnits(settings.amount, token.decimals).toString(),
  fromAddress: account.address,
  toChain: flow.destination.chainId,
  toToken: flow.destination.address,
})
console.log(
  'Deposit route:',
  (await executeRoute(lifi, convertQuoteToRoute(quote))).id
)
