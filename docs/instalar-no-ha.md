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

## Instalar

1. Neste PC, gere o pacote com `npm run package`.
2. No HA, instale e inicie o app oficial **Samba share**, com usuário e senha próprios.
3. No Windows, abra `\\ENDERECO-DO-HA` e entre na pasta `local_apps`. Em versões antigas ela se chama `addons`.
4. Copie para lá a pasta `release\pricedeck` inteira. O resultado deve ser `local_apps\pricedeck\config.yaml`.
5. Na loja de apps, abra o menu de três pontos, toque em **Check for updates** e procure **PriceDeck** em "Local apps".
6. Instale e inicie. Deixe **Start on boot** desligado.
7. Na aba **Log** deve aparecer `PriceDeck 0.1.0 ready`.
8. Ligue **Show in sidebar** para abrir pelo menu do HA.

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
2. Apague a pasta `local_apps\pricedeck`.
3. Se não for mais usar o Samba, pare ou desinstale também.

O backup completo só é necessário se algo além do PriceDeck tiver sido afetado.
