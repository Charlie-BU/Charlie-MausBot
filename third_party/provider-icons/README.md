# Provider icon sources

The provider icon picker vendors SVG paths so the app never fetches provider
artwork at runtime.

- Google Gemini, DeepSeek, Meta, Mistral AI, and OpenRouter: Simple Icons
  16.31.0, <https://github.com/simple-icons/simple-icons>, CC0 1.0.
- Amazon Web Services: Simple Icons 14.15.0, same source and license. The AWS
  mark labels the Amazon Bedrock choice.
- Microsoft Azure: Simple Icons 12.4.0, same source and license.
- Cohere: Lobe Icons 1.95.0,
  <https://github.com/lobehub/lobe-icons>, MIT License.
- Additional iOS provider marks in `lobe-ios.json` come from
  [Lobe Icons](https://github.com/lobehub/lobe-icons), MIT License
  ([license text](LICENSE-Lobe-Icons.txt)). The source is
  `@lobehub/icons-static-svg` 1.107.0. Each key names the lowercase
  `icons/<name>-color.svg` file or `icons/<name>.svg` when no color variant
  exists. Run `node apps/ios/Verification/web-design.mjs --write` to generate
  the iOS assets. A Web mark takes precedence when both sets include a name.
- The Oh My Pi provider uses its [official site icon](https://omp.sh/favicon.svg),
  kept as `omp.svg` only to identify the provider.

OpenAI, Anthropic, xAI, Qwen, and Moonshot reuse provider marks that were
already part of OpenMausBot.
