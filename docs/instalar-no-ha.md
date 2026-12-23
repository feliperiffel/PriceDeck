# Instalar no Home Assistant de casa

Vale para a versão de teste 0.1.0. Se algo parecer estranho, pare e vá para "Remover".

## O que o app pode e não pode fazer

- Não acessa a configuração, os dispositivos nem as entidades do HA.
- Não abre portas na rede. Só é acessível por dentro do HA, com login.
- Não inicia sozinho quando o HA reinicia (`boot: manual`).
- Usa a internet para consultar produtos pelo código de barras.

## Antes

1. Confirme que o seu HA tem a **loja de apps** (HA OS). O HA em container puro não tem.
2. Faça um **backup completo**: Settings > System > Backups. Baixe uma cópia para este PC.
3. Escolha um momento tranquilo. O HA não precisa reiniciar.

## Instalar por link

Precisa do repositório e do pacote do container **públicos** no GitHub (veja "Publicar", no fim).

Use a **loja de apps**, não o Marketplace (antigo HACS), que não instala apps.

1. Em Settings > Apps, abra a loja de apps.
2. No menu de três pontos, abra **Repositories** e adicione `https://github.com/feliperiffel/PriceDeck`.
3. Procure **PriceDeck** na loja, instale e inicie. Deixe **Start on boot** desligado.
4. Na aba **Log** deve aparecer `PriceDeck 0.1.0 ready`.
5. Ligue **Show in sidebar** para abrir pelo menu do HA.

Versões novas aparecem como atualização. Deixe **Auto update** desligado para decidir quando instalar.

## Alternativa: copiar a pasta

Funciona sem publicar nada. Não use junto com a instalação por link: seriam dois apps, com dados separados.

1. Neste PC, gere o pacote com `npm run package`.
2. No HA, instale e inicie o app oficial **Samba share**, com usuário e senha próprios.
3. No Windows, abra `\\ENDERECO-DO-HA` e entre na pasta `local_apps`. Em versões antigas ela se chama `addons`.
4. Copie para lá a pasta `release\pricedeck` inteira. O resultado deve ser `local_apps\pricedeck\config.yaml`.
5. Na loja de apps, abra o menu de três pontos, toque em **Check for updates** e procure **PriceDeck** em "Local apps".

## Testar nos celulares

A câmera ao vivo exige **HTTPS**, por exemplo pelo Nabu Casa. Em endereço `http://`, use a foto.

Faça no Android e no iPhone, dentro do app do Home Assistant:

1. Abra o PriceDeck e confira se aparece o seu nome em "Usuário".
2. Toque em **Câmera ao vivo**, permita o acesso e leia um produto.
3. Toque em **Tirar uma foto** e leia outro.
4. Leia de 20 a 30 produtos no total, misturando comida, limpeza, higiene e mercados diferentes.
5. Toque em **Copiar relatório** em cada celular e guarde o texto.

A lista de produtos é compartilhada entre os dois celulares.

## Remover

1. Na página do app, toque em **Stop** e depois em **Uninstall**. Isso apaga os dados do PriceDeck.
2. Se instalou por link, remova o endereço em **Repositories**.
3. Se copiou a pasta, apague `local_apps\pricedeck` e, se não for mais usar o Samba, desinstale-o também.

O backup completo só é necessário se algo além do PriceDeck tiver sido afetado.

## Publicar

Só para quem mantém o projeto.

**Uma vez:**
1. No GitHub, em Settings > General > Danger Zone, torne o repositório público.
2. Depois da primeira publicação, abra o pacote `pricedeck` no seu perfil (aba Packages). Se ele estiver privado, torne-o público em Package settings.

**A cada versão:**
1. Atualize a versão em `package.json` e em `pricedeck/config.yaml`, e descreva a mudança em `pricedeck/CHANGELOG.md`.
2. Envie primeiro só a tag, por exemplo `git push origin v0.2.0`. O fluxo **Release** testa em amd64 e ARM e publica o container.
3. Quando terminar, envie a `main`. Só então o HA mostra a atualização, com o container já disponível.
