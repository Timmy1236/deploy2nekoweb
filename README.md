> [!NOTE]
> This is a fork of the [original project](https://github.com/indiefellas/deploy2nekoweb). I created it to update it to the latest version of the Nekoweb API for my own personal website.

<div align="center">
  <img src="https://raw.githubusercontent.com/Timmy1236/deploy2nekoweb/refs/heads/main/assets/d2nekoweb.webp" width="700">

## _"The definitive GitHub Action for deploying your site to nekoweb!!!"_

</div>

**deploy2nekoweb** is a GitHub Action that efficiently deploys your website(s) to nekoweb with ease. Using the power of bun, it's never been more faster to deploy a update out to your site, whether it be a complete redesign, new page, or just fixing a simple typo.
<br/><br/>

# Usage

To use this action, you need to create a deploy.yml in the .github/workflows directory with the following content:

```yaml
on: [push]

jobs:
  test:
    runs-on: ubuntu-latest
    name: deploy2nekoweb
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      # your build step here

      - name: deploy2nekoweb
        uses: Timmy1236/deploy2nekoweb@main
        with:
          nekoweb-api-key: ${{ secrets.NEKOWEB_API_KEY }}
          nekoweb-domain: "yoursite.nekoweb.org"
          directory: "public"
          clean-install: "false"
```

# Config

> [!CAUTION]
> The API key variable **MUST** be added as a [secret](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets) in your repository. If you include it in the Action itself, people will be able to see your key and gain access to configure your website without your permission.

`nekoweb-api-key` - The [API key](https://nekoweb.org/api) from your Nekoweb account.<br/>
`nekoweb-domain` - The nekoweb site you will deploy to. (ex: my-site.nekoweb.org / my-site.com)<br/>
`directory` - The directory in your repository that will be deployed to Nekoweb.<br/>
`clean-install` - If you want to delete all the files on Nekoweb before uploading the new ones.