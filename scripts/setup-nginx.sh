#!/usr/bin/env bash

# Baixa e instala o nginx
if ! command -v nginx &> /dev/null; then
  echo "Instalando nginx..."
  
  if [[ "$OSTYPE" == "darwin"* ]]; then
    brew install nginx
  elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
    sudo apt update && sudo apt install nginx
  fi
fi

# Copia a configuração
sudo cp nginx/nginx.conf /etc/nginx/sites-available/nebula
sudo ln -sf /etc/nginx/sites-available/nebula /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo nginx

echo "Pronto! Acesse http://local.animes"