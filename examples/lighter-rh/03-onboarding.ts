import { setTimeout as sleep } from 'node:timers/promises'
import {
  ActionType,
  getGasRecommendation,
  getTermsAcceptance,
  isSetupOptionFor,
  isSubmittedOrAccepted,
  PerpsClient,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  lighterRhProvider,
  loadLighterWasm,
} from '@lifi/perps-sdk-provider-lighter'
import {
  createPublicClient,
  createWalletClient,
  http,
  isHex,
  parseUnits,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { robinhood } from 'viem/chains'

const settings = {
  provider: 'lighter-rh',
  storageFile: new URL('.perps-storage.json', import.meta.url),
  depositAmount: '10',
  pollSeconds: 10,
  maxDepositPolls: 30,
  accountMode: 'simpleTradingAccount',
  accountType: 'plus',
}

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const account = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(settings.storageFile)
const perps = new PerpsClient({ providers: [lighterRhProvider({ storage })] })
perps.setUserWallet(
  createWalletClient({ account, chain: robinhood, transport: http() })
)
await loadLighterWasm()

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

// For a new account, deposit USDG from Robinhood Chain.
// Keep ETH on that chain to pay the transaction fee.
if (!(await perps.accountExists(request.provider, request.address))) {
  const flow = await perps.getDepositFlow(request)
  if (flow?.kind !== 'venueDepositPipeline') {
    throw new Error('Expected the Lighter RH venue deposit.')
  }

  const gas = await getGasRecommendation(perps.client, {
    chainId: flow.chainId,
  })
  const balance = await createPublicClient({
    chain: robinhood,
    transport: http(),
  }).getBalance({ address: account.address })
  if (gas.recommended && balance < BigInt(gas.recommended.amount)) {
    throw new Error('Add ETH on Robinhood Chain for the deposit gas.')
  }

  const { results } = await perps.execute({
    ...request,
    action: ActionType.DEPOSIT,
    params: {
      amount: parseUnits(
        settings.depositAmount,
        flow.collateral.decimals
      ).toString(),
      tokenAddress: flow.collateral.address,
      chainId: flow.chainId,
    },
  })
  if (results.some((result) => !isSubmittedOrAccepted(result))) {
    throw new Error('First deposit failed.', { cause: results })
  }

  // Wait until Lighter reports the account. A submitted deposit is not enough.
  for (
    let poll = 0;
    !(await perps.accountExists(request.provider, request.address));
    poll++
  ) {
    if (poll === settings.maxDepositPolls) {
      throw new Error('Deposit not indexed yet. Check it before you retry.')
    }
    await sleep(settings.pollSeconds * 1_000)
  }
}

// Complete the checklist to register the API key and select the account
// mode and type.
let setup = await perps.checkSetup(request)
while (!setup.isReady) {
  const item = setup.checklist.find(({ satisfied }) => !satisfied)
  if (!item) {
    throw new Error('Setup is not ready. Check the account before you retry.')
  }

  const { options, type } = item.descriptor
  const option = options?.find(
    (entry) =>
      (isSetupOptionFor(entry, ActionType.ACCOUNT_MODE) &&
        entry.params.mode === settings.accountMode) ||
      (isSetupOptionFor(entry, ActionType.ACCOUNT_TYPE) &&
        entry.params.tier === settings.accountType)
  )
  if (options !== null && !option) {
    throw new Error(`No option for ${type} matches settings.`)
  }
  const step = setup.setup.find(({ action }) => action === type)
  const response = option
    ? await perps.executeProviderOption({ ...request, option })
    : step &&
      (await perps.executeProviderSetupAction({
        ...request,
        step,
        checklist: setup.checklist,
      }))
  if (
    !response ||
    response.results.some((result) => !isSubmittedOrAccepted(result))
  ) {
    throw new Error(`Setup action failed: ${type}`, {
      cause: response?.results,
    })
  }
  setup = await perps.checkSetup(request)
  if (
    setup.checklist.some(
      ({ descriptor, satisfied }) => descriptor.type === type && !satisfied
    )
  ) {
    throw new Error(`${type} is still pending. Check it before you retry.`)
  }
}
console.log('Ready to trade:', setup.isReady)
