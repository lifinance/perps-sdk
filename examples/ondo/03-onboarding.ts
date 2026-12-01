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

// Sign in with the wallet before you deposit. This creates the Ondo account.
// Complete setup to store the session and trading key for later examples.
let setup = await perps.checkSetup(request)
while (!setup.isReady) {
  const [step] = setup.setup
  if (!step) {
    throw new Error('Setup is not ready. Check the account before you retry.')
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
  if (
    !setup.isReady &&
    setup.setup.some(({ action }) => action === step.action)
  ) {
    throw new Error(`${step.action} is still pending. Check the account.`)
  }
}
console.log('Ready to trade.')

// Send the deposit to the Ondo deposit address, not to your wallet address.
const flow = await perps.getDepositFlow(request)
if (flow?.kind !== 'lifiSwap' || !flow.toAddress) {
  throw new Error('Expected a LI.FI route to the Ondo deposit address.')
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
  toAddress: flow.toAddress,
})
console.log(
  'Deposit route:',
  (await executeRoute(lifi, convertQuoteToRoute(quote))).id
)
