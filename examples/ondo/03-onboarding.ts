import {
  getTermsAcceptance,
  isSubmittedOrAccepted,
  PerpsClient,
} from '@lifi/perps-sdk'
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
  storageFile: new URL('.perps-storage.json', import.meta.url),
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
const storage = new LocalJSONFileAdapter(settings.storageFile)
const perps = new PerpsClient({ providers: [ondoProvider({ storage })] })
perps.setUserWallet(wallet)

const request = { provider: settings.provider, address: account.address }
const terms = await getTermsAcceptance(perps.client, request.address)
if (!terms.accepted) {
  const { results } = await perps.submitOnboarding({
    address: request.address,
    termsVersion: terms.termsVersion,
  })
  if (results.some((result) => !isSubmittedOrAccepted(result))) {
    throw new Error('Terms acceptance failed.', { cause: results })
  }
}

let setup = await perps.checkSetup(request)
while (!setup.isReady) {
  const [step] = setup.setup
  if (!step) {
    break
  }

  const { results } = await perps.executeProviderSetupAction({
    ...request,
    step,
    checklist: setup.checklist,
  })
  if (results.some((result) => !isSubmittedOrAccepted(result))) {
    throw new Error(`Setup action failed: ${step.action}`, { cause: results })
  }
  setup = await perps.checkSetup(request)
}
console.log('Ready to trade:', setup.isReady)

const flow = await perps.getDepositFlow(request)
if (flow?.kind !== 'lifiSwap') {
  throw new Error('Expected a LI.FI deposit route.')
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
